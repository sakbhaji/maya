import { config, isSerpApiConfigured } from '../config.js';
import { formatRouteWithIata } from './socialLeadCapture.js';

const FLIGHT_TIMEOUT_MS = 9000;
const flightCache = new Map();

function normalizeIata(codeOrCity = '') {
  const raw = String(codeOrCity || '').trim();
  if (/^[A-Za-z]{3}$/.test(raw)) return raw.toUpperCase();
  const mapped = formatRouteWithIata(raw);
  const firstCode = mapped.split(/\s*→\s*/)[0]?.trim() || '';
  return /^[A-Z]{3}$/.test(firstCode) ? firstCode : raw.toUpperCase().slice(0, 3);
}

function defaultFutureDate(daysAhead = 30) {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

/**
 * Search live cheapest airline tickets via SerpApi Google Flights with smart TTL caching
 * so identical route/date lookups never waste free monthly SerpApi credits.
 */
export async function searchCheapestFlights({
  departure,
  arrival,
  outboundDate = '',
  returnDate = '',
  adults = 1,
  currency = 'CAD',
  force = false,
  fetchFn = fetch,
} = {}) {
  if (!isSerpApiConfigured) {
    return {
      ok: false,
      cached: false,
      error: 'SERPAPI_API_KEY is not configured.',
      options: [],
    };
  }

  const depCode = normalizeIata(departure);
  const arrCode = normalizeIata(arrival);
  if (!depCode || !arrCode || depCode.length !== 3 || arrCode.length !== 3) {
    return {
      ok: false,
      cached: false,
      error: 'Valid 3-letter departure and arrival IATA codes (or known cities) are required.',
      options: [],
    };
  }

  const outDate = /^\d{4}-\d{2}-\d{2}$/.test(String(outboundDate || ''))
    ? String(outboundDate)
    : defaultFutureDate(30);
  const retDate = /^\d{4}-\d{2}-\d{2}$/.test(String(returnDate || '')) ? String(returnDate) : '';
  const pax = Math.max(1, Math.min(9, Number(adults) || 1));
  const curr = String(currency || config.agencyCurrency || 'CAD').toUpperCase();

  const cacheKey = `${depCode}|${arrCode}|${outDate}|${retDate}|${pax}|${curr}`;
  const ttlMs = (config.flightCacheSeconds || 900) * 1000;
  const cached = flightCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.ts < ttlMs) {
    return { ...cached.data, cached: true };
  }

  const apiKey = config.serpapiApiKey;
  const looksLikeSerpApiHex = /^[a-f0-9]{64}$/i.test(apiKey);

  const buildSerpApiUrl = () => {
    const p = new URLSearchParams({
      engine: 'google_flights',
      departure_id: depCode,
      arrival_id: arrCode,
      outbound_date: outDate,
      type: retDate ? '1' : '2', // 1 = Round trip, 2 = One way
      adults: String(pax),
      currency: curr,
      hl: 'en',
      api_key: apiKey,
    });
    if (retDate) p.set('return_date', retDate);
    return `https://serpapi.com/search.json?${p.toString()}`;
  };

  const buildSearchApiUrl = () => {
    const p = new URLSearchParams({
      engine: 'google_flights',
      departure_id: depCode,
      arrival_id: arrCode,
      outbound_date: outDate,
      flight_type: retDate ? 'round_trip' : 'one_way',
      adults: String(pax),
      currency: curr,
      hl: 'en',
      api_key: apiKey,
    });
    if (retDate) p.set('return_date', retDate);
    return `https://www.searchapi.io/api/v1/search?${p.toString()}`;
  };

  const providers = looksLikeSerpApiHex
    ? [
        { name: 'serpapi', url: buildSerpApiUrl() },
        { name: 'searchapi', url: buildSearchApiUrl() },
      ]
    : [
        { name: 'searchapi', url: buildSearchApiUrl() },
        { name: 'serpapi', url: buildSerpApiUrl() },
      ];

  try {
    let json = {};
    let lastError = 'Flight search failed';
    let usedProvider = providers[0].name;

    for (const provider of providers) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FLIGHT_TIMEOUT_MS);
      let res;
      let body = {};
      try {
        res = await fetchFn(provider.url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        body = await res.json().catch(() => ({}));
      } finally {
        clearTimeout(timer);
      }
      if (res.ok && !body.error) {
        json = body;
        usedProvider = provider.name;
        lastError = '';
        break;
      }
      lastError = body.error || `${provider.name} HTTP ${res.status}`;
      // Only retry alternate provider on auth/key errors
      if (!/invalid api key|unauthorized|api_key/i.test(String(lastError)) && res.status !== 401 && res.status !== 403) {
        break;
      }
    }

    if (lastError) {
      return {
        ok: false,
        cached: false,
        provider: usedProvider,
        error: lastError,
        options: [],
      };
    }

    const rawList = [
      ...(Array.isArray(json.best_flights) ? json.best_flights : []),
      ...(Array.isArray(json.other_flights) ? json.other_flights : []),
    ];

    const options = rawList
      .filter((f) => Number.isFinite(Number(f.price)))
      .sort((a, b) => Number(a.price) - Number(b.price))
      .slice(0, 4)
      .map((f) => {
        const legs = Array.isArray(f.flights) ? f.flights : [];
        const airlines = Array.from(new Set(legs.map((l) => l.airline).filter(Boolean)));
        const stops = Math.max(0, legs.length - 1);
        const totalMins = Number(f.total_duration || 0);
        const hrs = Math.floor(totalMins / 60);
        const mins = totalMins % 60;
        return {
          airline: airlines.join(' + ') || 'Airline',
          price: Number(f.price),
          currency: curr,
          stops,
          stopsLabel: stops === 0 ? 'Nonstop' : `${stops} stop${stops > 1 ? 's' : ''}`,
          duration: totalMins > 0 ? `${hrs}h ${mins}m` : 'N/A',
          platform: 'Google Flights',
          departureTime: legs[0]?.departure_airport?.time || '',
          arrivalTime: legs[legs.length - 1]?.arrival_airport?.time || '',
        };
      });

    const cheapest = options[0] || null;
    const summaryLine = cheapest
      ? `Cheapest on Google Flights: ${cheapest.airline} ~${cheapest.currency} $${cheapest.price} (${cheapest.stopsLabel}, ${cheapest.duration})`
      : 'No live fares returned for this date';

    const result = {
      ok: true,
      cached: false,
      route: `${depCode} → ${arrCode}`,
      tripType: retDate ? 'Round Trip' : 'One Way',
      outboundDate: outDate,
      returnDate: retDate || null,
      adults: pax,
      currency: curr,
      priceLevel: json.price_insights?.price_level || null,
      lowestPrice: json.price_insights?.lowest_price || cheapest?.price || null,
      googleFlightsUrl: json.search_metadata?.google_flights_url || null,
      cheapest,
      options,
      summaryLine,
    };

    flightCache.set(cacheKey, { ts: Date.now(), data: result });
    if (flightCache.size > 200) {
      const oldestKey = flightCache.keys().next().value;
      if (oldestKey) flightCache.delete(oldestKey);
    }

    return result;
  } catch (err) {
    return {
      ok: false,
      cached: false,
      error: err.message,
      options: [],
    };
  }
}

/**
 * Helper: extract departure/arrival IATA pair from a free-text route like "from Vancouver to Delhi"
 */
export function extractIataPairFromRoute(routeText = '') {
  const formatted = formatRouteWithIata(routeText);
  const parts = formatted.split(/\s*→\s*/).map((p) => p.trim());
  if (parts.length >= 2 && /^[A-Z]{3}$/.test(parts[0]) && /^[A-Z]{3}$/.test(parts[1])) {
    return { departure: parts[0], arrival: parts[1] };
  }
  return null;
}
