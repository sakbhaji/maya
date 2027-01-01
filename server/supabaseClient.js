import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { config, isSupabaseConfigured } from './config.js';

export const supabase = isSupabaseConfigured
  ? createClient(config.supabaseUrl, config.supabaseKey, {
      auth: { persistSession: false },
    })
  : null;

// In-memory demo store used ONLY when .env Supabase credentials are not yet configured.
// Allows instant local preview of the entire luxury dashboard & AI workflows.
const now = Date.now();
const day = 86400000;

const demoStore = {
  bookings: [
    {
      id: 'b-101',
      booking_ref: 'GT-2026-101',
      client_name: 'Harpreet Singh Gill',
      phone: '+1 905-555-0142',
      email: 'harpreet.gill@example.ca',
      service_type: 'Flight',
      origin_city: 'Toronto (YYZ)',
      destination: 'New Delhi (DEL)',
      travel_date: '2026-12-22',
      return_date: '2027-01-18',
      airline_or_provider: 'Air India Direct',
      lead_source: 'WhatsApp',
      amount_cad: 2180,
      profit_cad: 240,
      payment_status: 'Paid',
      booking_status: 'Confirmed',
      notes: '2 checked bags + wheelchair assistance',
      created_at: new Date(now - 2 * day).toISOString(),
    },
    {
      id: 'b-102',
      booking_ref: 'GT-2026-102',
      client_name: 'Simranjeet Kaur',
      phone: '+1 604-555-0198',
      email: 'simran.k@example.ca',
      service_type: 'Flight',
      origin_city: 'Vancouver (YVR)',
      destination: 'Amritsar (ATQ)',
      travel_date: '2026-12-28',
      return_date: '2027-01-25',
      airline_or_provider: 'Air Canada + Vistara',
      lead_source: 'Facebook',
      amount_cad: 2450,
      profit_cad: 290,
      payment_status: 'Paid',
      booking_status: 'Confirmed',
      notes: 'Window seat requested',
      created_at: new Date(now - 4 * day).toISOString(),
    },
    {
      id: 'b-103',
      booking_ref: 'GT-2026-103',
      client_name: 'Rajesh & Priya Sharma',
      phone: '+1 416-555-0174',
      email: 'rajesh.sharma@example.ca',
      service_type: 'Holiday Package',
      origin_city: 'Toronto (YYZ)',
      destination: 'Dubai & Abu Dhabi (7N)',
      travel_date: '2027-01-10',
      return_date: '2027-01-17',
      airline_or_provider: 'Emirates Holidays',
      lead_source: 'Facebook',
      amount_cad: 5890,
      profit_cad: 720,
      payment_status: 'Partial',
      booking_status: 'Confirmed',
      notes: '50% deposit received via Interac e-Transfer',
      created_at: new Date(now - 6 * day).toISOString(),
    },
    {
      id: 'b-104',
      booking_ref: 'GT-2026-104',
      client_name: 'Gurpreet Dhillon',
      phone: '+1 403-555-0133',
      email: 'g.dhillon@example.ca',
      service_type: 'Visa',
      origin_city: 'Calgary (YYC)',
      destination: 'Canada Super Visa (Parents)',
      travel_date: '2027-02-01',
      return_date: null,
      airline_or_provider: 'IRCC Super Visa Filing',
      lead_source: 'WhatsApp',
      amount_cad: 950,
      profit_cad: 550,
      payment_status: 'Paid',
      booking_status: 'Pending Docs',
      notes: 'Waiting for medical exam receipt',
      created_at: new Date(now - 10 * day).toISOString(),
    },
    {
      id: 'b-105',
      booking_ref: 'GT-2026-105',
      client_name: 'Neha Patel',
      phone: '+1 647-555-0119',
      email: 'neha.patel@example.ca',
      service_type: 'Hotel',
      origin_city: 'Brampton (YYZ)',
      destination: 'Taj Lands End, Mumbai (5N)',
      travel_date: '2027-01-05',
      return_date: '2027-01-10',
      airline_or_provider: 'Taj Hotels',
      lead_source: 'Referral',
      amount_cad: 1640,
      profit_cad: 210,
      payment_status: 'Paid',
      booking_status: 'Confirmed',
      notes: 'Sea view room with breakfast',
      created_at: new Date(now - 18 * day).toISOString(),
    },
    {
      id: 'b-106',
      booking_ref: 'GT-2026-106',
      client_name: 'Amanpreet Sandhu',
      phone: '+1 780-555-0165',
      email: 'aman.sandhu@example.ca',
      service_type: 'Flight',
      origin_city: 'Edmonton (YEG)',
      destination: 'Chandigarh (IXC)',
      travel_date: '2026-12-19',
      return_date: '2027-01-12',
      airline_or_provider: 'KLM Royal Dutch',
      lead_source: 'WhatsApp',
      amount_cad: 1980,
      profit_cad: 215,
      payment_status: 'Paid',
      booking_status: 'Confirmed',
      notes: 'Vegetarian meal confirmed',
      created_at: new Date(now - 28 * day).toISOString(),
    },
    {
      id: 'b-107',
      booking_ref: 'GT-2026-107',
      client_name: 'Vikramjit Malhotra',
      phone: '+1 905-555-0188',
      email: 'vikram.m@example.ca',
      service_type: 'Holiday Package',
      origin_city: 'Toronto (YYZ)',
      destination: 'Cancun All-Inclusive (5N)',
      travel_date: '2027-01-20',
      return_date: '2027-01-25',
      airline_or_provider: 'Sunwing / Riu Palace',
      lead_source: 'Facebook',
      amount_cad: 3420,
      profit_cad: 410,
      payment_status: 'Paid',
      booking_status: 'Confirmed',
      notes: 'Family of 3, airport transfer included',
      created_at: new Date(now - 42 * day).toISOString(),
    },
    {
      id: 'b-108',
      booking_ref: 'GT-2026-108',
      client_name: 'Manpreet Brar',
      phone: '+1 604-555-0127',
      email: 'manpreet.brar@example.ca',
      service_type: 'Visa',
      origin_city: 'Surrey (YVR)',
      destination: 'India e-Visa + OCI Renewal',
      travel_date: '2027-01-15',
      return_date: null,
      airline_or_provider: 'BLS India Services',
      lead_source: 'WhatsApp',
      amount_cad: 480,
      profit_cad: 220,
      payment_status: 'Pending',
      booking_status: 'In Progress',
      notes: 'Application submitted, tracking active',
      created_at: new Date(now - 64 * day).toISOString(),
    },
    {
      id: 'b-109',
      booking_ref: 'GT-2026-109',
      client_name: 'Ananya Verma',
      phone: '+1 416-555-0155',
      email: 'ananya.v@example.ca',
      service_type: 'Flight',
      origin_city: 'Toronto (YYZ)',
      destination: 'Mumbai (BOM)',
      travel_date: '2026-11-28',
      return_date: '2026-12-14',
      airline_or_provider: 'Etihad Airways',
      lead_source: 'Facebook',
      amount_cad: 1890,
      profit_cad: 195,
      payment_status: 'Paid',
      booking_status: 'Completed',
      notes: 'Completed smoothly',
      created_at: new Date(now - 95 * day).toISOString(),
    },
    {
      id: 'b-110',
      booking_ref: 'GT-2026-110',
      client_name: 'Jaswinder Grewal',
      phone: '+1 905-555-0191',
      email: 'jas.grewal@example.ca',
      service_type: 'Hotel',
      origin_city: 'Mississauga (YYZ)',
      destination: 'Atlantis The Palm, Dubai (4N)',
      travel_date: '2026-11-15',
      return_date: '2026-11-19',
      airline_or_provider: 'Atlantis Resorts',
      lead_source: 'Walk-in',
      amount_cad: 2760,
      profit_cad: 340,
      payment_status: 'Paid',
      booking_status: 'Completed',
      notes: 'Honeymoon suite upgrade',
      created_at: new Date(now - 120 * day).toISOString(),
    },
  ],
  leads: [
    {
      id: 'l-201',
      client_name: 'Karanvir Sidhu',
      phone: '+1 905-555-0201',
      email: 'karan.sidhu@example.ca',
      source: 'WhatsApp',
      service_interest: 'Flight',
      route_or_destination: 'Toronto (YYZ) -> Delhi (DEL) x2',
      travel_month: 'January 2027',
      budget_cad: 3800,
      status: 'Quoted',
      notes: 'Sent Air India & Air Canada options on WhatsApp',
      created_at: new Date(now - 3 * 3600000).toISOString(),
    },
    {
      id: 'l-202',
      client_name: 'Pooja Mehta',
      phone: '+1 647-555-0202',
      email: 'pooja.m@example.ca',
      source: 'Facebook',
      service_interest: 'Holiday Package',
      route_or_destination: 'Bali Luxury Honeymoon (8N)',
      travel_month: 'February 2027',
      budget_cad: 5200,
      status: 'New',
      notes: 'Came from Facebook Winter Holiday Ad',
      created_at: new Date(now - 6 * 3600000).toISOString(),
    },
    {
      id: 'l-203',
      client_name: 'Balwinder Kaur',
      phone: '+1 604-555-0203',
      email: null,
      source: 'WhatsApp',
      service_interest: 'Visa',
      route_or_destination: 'Parents Visitor Visa (India -> Canada)',
      travel_month: 'March 2027',
      budget_cad: 1100,
      status: 'Contacted',
      notes: 'Needs invitation letter checklist',
      created_at: new Date(now - 1 * day).toISOString(),
    },
    {
      id: 'l-204',
      client_name: 'Rohan Kapoor',
      phone: '+1 416-555-0204',
      email: 'rohan.k@example.ca',
      source: 'Facebook',
      service_interest: 'Flight',
      route_or_destination: 'Vancouver (YVR) -> Mumbai (BOM)',
      travel_month: 'January 2027',
      budget_cad: 1950,
      status: 'Quoted',
      notes: 'Looking for 1-stop shortest layover',
      created_at: new Date(now - 2 * day).toISOString(),
    },
    {
      id: 'l-205',
      client_name: 'Sukhdeep Chahal',
      phone: '+1 403-555-0205',
      email: null,
      source: 'Facebook',
      service_interest: 'Hotel',
      route_or_destination: 'Banff Fairmont Springs (3N)',
      travel_month: 'December 2026',
      budget_cad: 1800,
      status: 'New',
      notes: 'Asked via FB Messenger for Christmas weekend',
      created_at: new Date(now - 3 * day).toISOString(),
    },
    {
      id: 'l-206',
      client_name: 'Meera Krishnan',
      phone: '+1 647-555-0206',
      email: 'meera.k@example.ca',
      source: 'WhatsApp',
      service_interest: 'Flight',
      route_or_destination: 'Toronto (YYZ) -> Bengaluru (BLR)',
      travel_month: 'February 2027',
      budget_cad: 2200,
      status: 'Converted',
      notes: 'Converted into confirmed Lufthansa ticket',
      created_at: new Date(now - 5 * day).toISOString(),
    },
  ],
  chat_sessions: [
    {
      id: 's-demo-1',
      title: 'December Canada-India Flight Revenue',
      created_at: new Date(now - 2 * 3600000).toISOString(),
      updated_at: new Date(now - 2 * 3600000).toISOString(),
    },
    {
      id: 's-demo-2',
      title: 'Pending Visa & FB Leads Follow-up',
      created_at: new Date(now - 4 * day).toISOString(),
      updated_at: new Date(now - 4 * day).toISOString(),
    },
  ],
  chat_messages: {
    's-demo-1': [
      {
        id: 'm-1',
        session_id: 's-demo-1',
        role: 'user',
        content: 'Show me a quick summary of our Guruji Travel revenue and active FB/WhatsApp leads.',
        actions_json: [],
        created_at: new Date(now - 2 * 3600000).toISOString(),
      },
      {
        id: 'm-2',
        session_id: 's-demo-1',
        role: 'assistant',
        content:
          'Namaste! Here is your live snapshot from Supabase:\n\n- **Total Revenue:** $23,640 CAD across 10 bookings (Net Profit: $3,390 CAD)\n- **Top Services:** Flights (4 bookings) and Holiday Packages (2 bookings, $9,310 CAD)\n- **Active Leads:** 6 leads (3 from Facebook, 3 from WhatsApp) — **Pooja Mehta** (Bali Honeymoon, $5,200 CAD) and **Sukhdeep Chahal** (Banff Hotel) are marked **New** and ready for follow-up.\n\nWant me to add a new booking or update any lead status?',
        actions_json: [{ tool: 'get_dashboard_summary', summary: 'Read live KPIs from Supabase' }],
        created_at: new Date(now - 2 * 3600000 + 3000).toISOString(),
      },
    ],
    's-demo-2': [],
  },
};

function generateBookingRef() {
  const yr = new Date().getFullYear();
  const rnd = Math.floor(1000 + Math.random() * 9000);
  return `GT-${yr}-${rnd}`;
}

export const db = {
  async listBookings(filters = {}) {
    if (supabase) {
      let query = supabase.from('bookings').select('*').order('created_at', { ascending: false });
      if (filters.service_type && filters.service_type !== 'All') {
        query = query.eq('service_type', filters.service_type);
      }
      if (filters.booking_status && filters.booking_status !== 'All') {
        query = query.eq('booking_status', filters.booking_status);
      }
      if (filters.payment_status && filters.payment_status !== 'All') {
        query = query.eq('payment_status', filters.payment_status);
      }
      if (filters.lead_source && filters.lead_source !== 'All') {
        query = query.eq('lead_source', filters.lead_source);
      }
      if (filters.search) {
        const q = String(filters.search).replace(/[%_,.()*\\]/g, '').trim();
        if (q) {
          query = query.or(
            `client_name.ilike.%${q}%,destination.ilike.%${q}%,booking_ref.ilike.%${q}%,airline_or_provider.ilike.%${q}%`
          );
        }
      }
      if (filters.limit) {
        query = query.limit(Number(filters.limit));
      }
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return data || [];
    }

    let rows = [...demoStore.bookings];
    if (filters.service_type && filters.service_type !== 'All') {
      rows = rows.filter((r) => r.service_type.toLowerCase() === filters.service_type.toLowerCase());
    }
    if (filters.booking_status && filters.booking_status !== 'All') {
      rows = rows.filter((r) => r.booking_status.toLowerCase() === filters.booking_status.toLowerCase());
    }
    if (filters.payment_status && filters.payment_status !== 'All') {
      rows = rows.filter((r) => r.payment_status.toLowerCase() === filters.payment_status.toLowerCase());
    }
    if (filters.lead_source && filters.lead_source !== 'All') {
      rows = rows.filter((r) => r.lead_source.toLowerCase() === filters.lead_source.toLowerCase());
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      rows = rows.filter(
        (r) =>
          r.client_name.toLowerCase().includes(q) ||
          r.destination.toLowerCase().includes(q) ||
          r.booking_ref.toLowerCase().includes(q) ||
          (r.airline_or_provider || '').toLowerCase().includes(q)
      );
    }
    rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return filters.limit ? rows.slice(0, Number(filters.limit)) : rows;
  },

  async createBooking(payload) {
    const record = {
      booking_ref: payload.booking_ref || generateBookingRef(),
      client_name: payload.client_name,
      phone: payload.phone || null,
      email: payload.email || null,
      service_type: payload.service_type || 'Flight',
      origin_city: payload.origin_city || 'Toronto (YYZ)',
      destination: payload.destination || 'New Delhi (DEL)',
      travel_date: payload.travel_date || null,
      return_date: payload.return_date || null,
      airline_or_provider: payload.airline_or_provider || null,
      lead_source: payload.lead_source || 'WhatsApp',
      amount_cad: Number(payload.amount_cad) || 0,
      amount_paid_cad:
        payload.amount_paid_cad !== undefined && payload.amount_paid_cad !== ''
          ? Math.max(0, Number(payload.amount_paid_cad) || 0)
          : 0,
      payment_due_date: payload.payment_due_date ? String(payload.payment_due_date).trim() : null,
      profit_cad: Number(payload.profit_cad) || 0,
      payment_status: payload.payment_status || 'Pending',
      booking_status: payload.booking_status || 'Confirmed',
      notes: payload.notes || null,
    };

    if (supabase) {
      const { data, error } = await supabase.from('bookings').insert(record).select().single();
      if (error) throw new Error(error.message);
      return data;
    }

    const created = {
      id: `b-${crypto.randomUUID().slice(0, 8)}`,
      ...record,
      created_at: new Date().toISOString(),
    };
    demoStore.bookings.unshift(created);
    return created;
  },

  async updateBooking(idOrRef, updates) {
    const allowed = [
      'client_name',
      'phone',
      'email',
      'service_type',
      'origin_city',
      'destination',
      'travel_date',
      'return_date',
      'airline_or_provider',
      'lead_source',
      'amount_cad',
      'amount_paid_cad',
      'payment_due_date',
      'profit_cad',
      'payment_status',
      'booking_status',
      'notes',
    ];
    const patch = {};
    for (const key of allowed) {
      if (updates[key] !== undefined) {
        if (key === 'amount_cad' || key === 'profit_cad' || key === 'amount_paid_cad') {
          patch[key] = Math.max(0, Number(updates[key]) || 0);
        } else if (key === 'payment_due_date') {
          patch[key] = updates[key] ? String(updates[key]).trim() : null;
        } else {
          patch[key] = updates[key];
        }
      }
    }

    if (supabase) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrRef);
      const col = isUuid ? 'id' : 'booking_ref';
      const { data, error } = await supabase.from('bookings').update(patch).eq(col, idOrRef).select().single();
      if (error) throw new Error(error.message);
      return data;
    }

    const idx = demoStore.bookings.findIndex((b) => b.id === idOrRef || b.booking_ref === idOrRef);
    if (idx === -1) throw new Error(`Booking ${idOrRef} not found`);
    demoStore.bookings[idx] = { ...demoStore.bookings[idx], ...patch };
    return demoStore.bookings[idx];
  },

  async deleteBooking(idOrRef) {
    if (supabase) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrRef);
      const col = isUuid ? 'id' : 'booking_ref';
      const { error } = await supabase.from('bookings').delete().eq(col, idOrRef);
      if (error) throw new Error(error.message);
      return { deleted: true, identifier: idOrRef };
    }

    const before = demoStore.bookings.length;
    demoStore.bookings = demoStore.bookings.filter((b) => b.id !== idOrRef && b.booking_ref !== idOrRef);
    if (demoStore.bookings.length === before) throw new Error(`Booking ${idOrRef} not found`);
    return { deleted: true, identifier: idOrRef };
  },

  async listLeads(filters = {}) {
    if (supabase) {
      let query = supabase
        .from('leads')
        .select('*')
        .order('updated_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false });
      if (filters.source && filters.source !== 'All') {
        query = query.eq('source', filters.source);
      }
      if (filters.status && filters.status !== 'All') {
        query = query.eq('status', filters.status);
      }
      if (filters.temperature && filters.temperature !== 'All') {
        query = query.eq('temperature', filters.temperature);
      }
      if (filters.service_interest && filters.service_interest !== 'All') {
        query = query.eq('service_interest', filters.service_interest);
      }
      if (filters.search) {
        const q = String(filters.search).replace(/[%_,.()*\\]/g, '').trim();
        if (q) {
          query = query.or(
            `client_name.ilike.%${q}%,route_or_destination.ilike.%${q}%,phone.ilike.%${q}%,notes.ilike.%${q}%`
          );
        }
      }
      if (filters.limit) {
        query = query.limit(Number(filters.limit));
      }
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return data || [];
    }

    let rows = [...demoStore.leads];
    if (filters.source && filters.source !== 'All') {
      rows = rows.filter((r) => r.source.toLowerCase() === filters.source.toLowerCase());
    }
    if (filters.status && filters.status !== 'All') {
      rows = rows.filter((r) => r.status.toLowerCase() === filters.status.toLowerCase());
    }
    if (filters.temperature && filters.temperature !== 'All') {
      rows = rows.filter((r) => (r.temperature || 'Warm').toLowerCase() === filters.temperature.toLowerCase());
    }
    if (filters.service_interest && filters.service_interest !== 'All') {
      rows = rows.filter((r) => r.service_interest.toLowerCase() === filters.service_interest.toLowerCase());
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      rows = rows.filter(
        (r) =>
          r.client_name.toLowerCase().includes(q) ||
          (r.route_or_destination || '').toLowerCase().includes(q) ||
          (r.phone || '').toLowerCase().includes(q) ||
          (r.notes || '').toLowerCase().includes(q)
      );
    }
    rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return filters.limit ? rows.slice(0, Number(filters.limit)) : rows;
  },

  async createLead(payload) {
    const record = {
      client_name: payload.client_name,
      phone: payload.phone || null,
      email: payload.email || null,
      source: payload.source || 'WhatsApp',
      service_interest: payload.service_interest || 'Flight',
      route_or_destination: payload.route_or_destination || null,
      travel_month: payload.travel_month || null,
      budget_cad: Number(payload.budget_cad) || 0,
      temperature: payload.temperature || 'Warm',
      status: payload.status || 'New',
      notes: payload.notes || null,
    };

    if (supabase) {
      const { data, error } = await supabase.from('leads').insert(record).select().single();
      if (error) throw new Error(error.message);
      return data;
    }

    const created = {
      id: `l-${crypto.randomUUID().slice(0, 8)}`,
      ...record,
      created_at: new Date().toISOString(),
    };
    demoStore.leads.unshift(created);
    return created;
  },

  async updateLead(id, updates) {
    const allowed = [
      'client_name',
      'phone',
      'email',
      'source',
      'service_interest',
      'route_or_destination',
      'travel_month',
      'budget_cad',
      'temperature',
      'status',
      'notes',
    ];
    const patch = {};
    for (const key of allowed) {
      if (updates[key] !== undefined) {
        patch[key] = key === 'budget_cad' ? Number(updates[key]) : updates[key];
      }
    }

    if (supabase) {
      const { data, error } = await supabase.from('leads').update(patch).eq('id', id).select().single();
      if (error) throw new Error(error.message);
      return data;
    }

    const idx = demoStore.leads.findIndex((l) => l.id === id);
    if (idx === -1) throw new Error(`Lead ${id} not found`);
    demoStore.leads[idx] = { ...demoStore.leads[idx], ...patch };
    return demoStore.leads[idx];
  },

  async deleteLead(id) {
    if (supabase) {
      const { error } = await supabase.from('leads').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return { deleted: true, id };
    }
    const before = demoStore.leads.length;
    demoStore.leads = demoStore.leads.filter((l) => l.id !== id);
    if (demoStore.leads.length === before) throw new Error(`Lead ${id} not found`);
    return { deleted: true, id };
  },

  async getDashboardSummary() {
    const [bookings, leads] = await Promise.all([this.listBookings(), this.listLeads()]);

    const activeBookings = bookings.filter((b) => b.booking_status !== 'Cancelled');
    const totalRevenue = activeBookings.reduce((sum, b) => sum + Number(b.amount_cad || 0), 0);
    const totalProfit = activeBookings.reduce((sum, b) => sum + Number(b.profit_cad || 0), 0);
    const pendingPayments = activeBookings
      .filter((b) => b.payment_status === 'Pending' || b.payment_status === 'Partial')
      .reduce((sum, b) => sum + Number(b.amount_cad || 0), 0);

    const fbLeads = leads.filter((l) => l.source === 'Facebook').length;
    const waLeads = leads.filter((l) => l.source === 'WhatsApp').length;
    const convertedLeads = leads.filter((l) => l.status === 'Converted').length;
    const conversionRate = leads.length ? Math.round((convertedLeads / leads.length) * 100) : 0;

    // Service breakdown
    const serviceOrder = ['Flight', 'Holiday Package', 'Visa', 'Hotel'];
    const serviceBreakdown = serviceOrder.map((service) => {
      const items = activeBookings.filter((b) => b.service_type === service);
      return {
        name: service,
        count: items.length,
        revenue: items.reduce((s, b) => s + Number(b.amount_cad || 0), 0),
        profit: items.reduce((s, b) => s + Number(b.profit_cad || 0), 0),
      };
    });

    // Lead source breakdown (combined leads + booking attribution)
    const sourceOrder = ['WhatsApp', 'Facebook', 'Referral', 'Walk-in'];
    const leadSourceBreakdown = sourceOrder.map((src) => ({
      source: src,
      leads: leads.filter((l) => l.source === src).length,
      bookings: activeBookings.filter((b) => b.lead_source === src).length,
      revenue: activeBookings
        .filter((b) => b.lead_source === src)
        .reduce((s, b) => s + Number(b.amount_cad || 0), 0),
    }));

    // Monthly revenue & profit trend (last 6 months)
    const monthBuckets = new Map();
    const refDate = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(refDate.getFullYear(), refDate.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-CA', { month: 'short' });
      monthBuckets.set(key, { key, month: label, revenue: 0, profit: 0, bookings: 0 });
    }
    for (const b of activeBookings) {
      const d = new Date(b.created_at);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (monthBuckets.has(key)) {
        const entry = monthBuckets.get(key);
        entry.revenue += Number(b.amount_cad || 0);
        entry.profit += Number(b.profit_cad || 0);
        entry.bookings += 1;
      }
    }

    return {
      kpis: {
        totalRevenue,
        totalProfit,
        totalBookings: activeBookings.length,
        totalLeads: leads.length,
        fbLeads,
        waLeads,
        newLeads: leads.filter((l) => l.status === 'New').length,
        pendingVisas: activeBookings.filter(
          (b) => b.service_type === 'Visa' && b.booking_status !== 'Completed'
        ).length,
        pendingPayments,
        conversionRate,
      },
      monthlyTrend: Array.from(monthBuckets.values()),
      serviceBreakdown,
      leadSourceBreakdown,
      recentBookings: bookings.slice(0, 8),
      recentLeads: leads.slice(0, 6),
    };
  },

  async listChatSessions() {
    if (supabase) {
      const { data, error } = await supabase
        .from('chat_sessions')
        .select('*')
        .neq('title', '__MAYA_LIVING_MEMORY__')
        .neq('title', '__MAYA_POSTER_STORE__')
        .neq('title', '__JARVIS_AGENT_STORE__')
        .order('updated_at', { ascending: false })
        .limit(40);
      if (error) throw new Error(error.message);
      return data || [];
    }
    return [...demoStore.chat_sessions].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  },

  async createChatSession(title = 'New Chat') {
    if (supabase) {
      const { data, error } = await supabase
        .from('chat_sessions')
        .insert({ title })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    }
    const session = {
      id: `s-${crypto.randomUUID().slice(0, 8)}`,
      title,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    demoStore.chat_sessions.unshift(session);
    demoStore.chat_messages[session.id] = [];
    return session;
  },

  async updateChatSessionTitle(sessionId, title) {
    if (supabase) {
      await supabase
        .from('chat_sessions')
        .update({ title, updated_at: new Date().toISOString() })
        .eq('id', sessionId);
      return;
    }
    const s = demoStore.chat_sessions.find((x) => x.id === sessionId);
    if (s) {
      s.title = title;
      s.updated_at = new Date().toISOString();
    }
  },

  async deleteChatSession(sessionId) {
    if (supabase) {
      const { error } = await supabase.from('chat_sessions').delete().eq('id', sessionId);
      if (error) throw new Error(error.message);
      return;
    }
    demoStore.chat_sessions = demoStore.chat_sessions.filter((s) => s.id !== sessionId);
    delete demoStore.chat_messages[sessionId];
  },

  async getChatMessages(sessionId) {
    if (supabase) {
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      return data || [];
    }
    return demoStore.chat_messages[sessionId] || [];
  },

  async saveChatMessage(sessionId, role, content, actions = []) {
    if (supabase) {
      const { data, error } = await supabase
        .from('chat_messages')
        .insert({
          session_id: sessionId,
          role,
          content,
          actions_json: actions,
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      await supabase
        .from('chat_sessions')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', sessionId);
      return data;
    }
    const msg = {
      id: `m-${crypto.randomUUID().slice(0, 8)}`,
      session_id: sessionId,
      role,
      content,
      actions_json: actions,
      created_at: new Date().toISOString(),
    };
    if (!demoStore.chat_messages[sessionId]) demoStore.chat_messages[sessionId] = [];
    demoStore.chat_messages[sessionId].push(msg);
    const s = demoStore.chat_sessions.find((x) => x.id === sessionId);
    if (s) s.updated_at = new Date().toISOString();
    return msg;
  },

  async searchPastChatMessages(query = '', limit = 20) {
    const cap = Math.max(1, Math.min(40, Number(limit) || 20));
    const q = String(query || '').trim();
    if (supabase) {
      const { data: sessions } = await supabase
        .from('chat_sessions')
        .select('id, title, updated_at')
        .neq('title', '__MAYA_LIVING_MEMORY__')
        .neq('title', '__MAYA_POSTER_STORE__')
        .neq('title', '__JARVIS_AGENT_STORE__')
        .order('updated_at', { ascending: false })
        .limit(60);
      const allowedSessionIds = (sessions || []).map((s) => s.id).filter(Boolean);
      if (allowedSessionIds.length === 0) return [];
      const sanitizedQ = q.replace(/[%_,.()*\\]/g, '').trim();
      const msgQuery = supabase
        .from('chat_messages')
        .select('id, session_id, role, content, created_at')
        .in('session_id', allowedSessionIds)
        .order('created_at', { ascending: false })
        .limit(cap);
      const msgRes = sanitizedQ ? await msgQuery.ilike('content', `%${sanitizedQ}%`) : await msgQuery;
      if (msgRes.error) throw new Error(msgRes.error.message);
      const titleById = new Map((sessions || []).map((s) => [s.id, s.title]));
      return (msgRes.data || []).map((m) => ({
        session_id: m.session_id,
        session_title: titleById.get(m.session_id) || 'Saved Chat',
        role: m.role,
        content: String(m.content || '').slice(0, 600),
        created_at: m.created_at,
      }));
    }
    const all = [];
    for (const s of demoStore.chat_sessions) {
      for (const m of demoStore.chat_messages[s.id] || []) {
        if (!q || String(m.content || '').toLowerCase().includes(q.toLowerCase())) {
          all.push({
            session_id: s.id,
            session_title: s.title,
            role: m.role,
            content: String(m.content || '').slice(0, 600),
            created_at: m.created_at,
          });
        }
      }
    }
    all.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return all.slice(0, cap);
  },
};
