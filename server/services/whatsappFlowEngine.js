/**
 * Guruji Travel Autonomous WhatsApp Interactive Flow Engine
 *
 * Implements the multilingual Click-to-WhatsApp / Inbound Interactive Menu flow
 * (Meta Cloud API interactive list + 3-button replies + step-by-step input capture)
 * covering:
 *   1. Flights (One-Way, Round-Trip, Multi-City)
 *   2. Hotels & Packages (Hotel Booking, Holiday Package, All-Inclusive)
 *   3. Visa & OCI Guidance (Canada Visitor, Super Visa, India e-Visa, OCI, US B1/B2)
 *   4. Travel Insurance (Super Visa, Travel Medical, Trip Cancellation, Visitor)
 *   5. Groups, Weddings & Cars (Corporate, Destination Wedding, Group, Car Rental, Deals)
 *   6. Manage Booking (Itinerary, Change, Cancel, Refund, Baggage, Seat, Check-in, Status)
 *
 * Never intercepts Owner WhatsApp Mode (Pankaj Ji / Avadh Ji).
 */

const FLOW_SESSION_TTL_MS = 45 * 60 * 1000; // 45 minutes of inactivity resets flow cleanly

let flowEnabled = true;
let strictButtonMode = true; // Pure button/list flow: never let AI interrupt customer flows
const activeSessions = new Map(); // tail10 -> { nodeKey, vars, serviceCategory, selectedOption, updatedAt }

export const GURUJI_FLOW_CONFIG = {
  id: 'guruji_travel_autonomous_assistant',
  name: 'Guruji Travel Autonomous Assistant',
  description:
    'Multilingual WhatsApp travel assistant for Guruji Travel (Canada) covering Flights, Hotels/Packages, Visas/OCI, Insurance, Groups/Cars, and Booking Support.',
  status: 'active',
  trigger_type: 'keyword',
  trigger_config: {
    keywords: [
      'hi',
      'hello',
      'menu',
      'travel',
      'flight',
      'visa',
      'insurance',
      'hotel',
      'sat sri akal',
      'namaste',
    ],
    match_type: 'contains',
    also_trigger_on_first_inbound: true,
  },
  entry_node_id: 'main_menu',
};

export const GURUJI_FLOW_NODES = {
  main_menu: {
    node_key: 'main_menu',
    node_type: 'send_list',
    config: {
      header_text: 'Guruji Travel (Canada)',
      text: 'Welcome to Guruji Travel (gurujitravel.ca)! Please tap "Browse Services" below and choose what you need:',
      footer_text: 'Prices in CAD • Button Menu',
      button_label: 'Browse Services',
      sections: [
        {
          title: 'Travel & Booking',
          rows: [
            {
              reply_id: 'cat_flights',
              title: 'Flights',
              description: 'One-way, Round-trip & Multi-city',
              next_node_key: 'flights_menu',
              service_interest: 'Flight',
            },
            {
              reply_id: 'cat_stays',
              title: 'Hotels & Packages',
              description: 'Hotels, Holidays & All-Inclusive Resorts',
              next_node_key: 'stays_menu',
              service_interest: 'Holiday Package',
            },
            {
              reply_id: 'cat_visas',
              title: 'Visa & OCI Guidance',
              description: 'Canada Visitor, Super Visa, India e-Visa, OCI, US',
              next_node_key: 'visas_menu',
              service_interest: 'Visa',
            },
            {
              reply_id: 'cat_insurance',
              title: 'Travel Insurance',
              description: 'Super Visa, Medical, Cancellation & Visitor',
              next_node_key: 'insurance_menu',
              service_interest: 'Insurance',
            },
            {
              reply_id: 'cat_groups',
              title: 'Groups, Weddings & Cars',
              description: 'Corporate, Weddings, Group Fares, Cars & Deals',
              next_node_key: 'groups_cars_menu',
              service_interest: 'Holiday Package',
            },
            {
              reply_id: 'cat_manage',
              title: 'Manage Booking',
              description: 'Changes, Cancel, Refunds, Seats, Bags & Status',
              next_node_key: 'manage_menu',
              service_interest: 'Existing Booking',
            },
          ],
        },
      ],
    },
  },

  flights_menu: {
    node_key: 'flights_menu',
    node_type: 'send_buttons',
    config: {
      text: 'Select your Flight trip type:',
      footer_text: 'Type menu anytime to go back',
      buttons: [
        { reply_id: 'fl_one_way', title: 'One-Way Flight', next_node_key: 'ask_origin', service_interest: 'Flight' },
        { reply_id: 'fl_round_trip', title: 'Round-Trip', next_node_key: 'ask_origin', service_interest: 'Flight' },
        { reply_id: 'fl_multi_city', title: 'Multi-City', next_node_key: 'ask_multi_city', service_interest: 'Flight' },
      ],
    },
  },

  stays_menu: {
    node_key: 'stays_menu',
    node_type: 'send_buttons',
    config: {
      text: 'Choose Hotels, Holiday Packages, or All-Inclusive Resorts:',
      footer_text: 'Type menu anytime to go back',
      buttons: [
        { reply_id: 'stay_hotel', title: 'Hotel Booking', next_node_key: 'ask_destination', service_interest: 'Hotel' },
        { reply_id: 'stay_package', title: 'Holiday Package', next_node_key: 'ask_origin', service_interest: 'Holiday Package' },
        { reply_id: 'stay_resort', title: 'All-Inclusive', next_node_key: 'ask_origin', service_interest: 'Holiday Package' },
      ],
    },
  },

  visas_menu: {
    node_key: 'visas_menu',
    node_type: 'send_list',
    config: {
      text: 'Select the Visa / OCI guidance you need (general checklist assistance only):',
      footer_text: 'Type menu anytime to go back',
      button_label: 'Choose Visa',
      sections: [
        {
          title: 'Visa & OCI Services',
          rows: [
            { reply_id: 'visa_ca_visitor', title: 'Canada Visitor Visa', next_node_key: 'ask_citizenship', service_interest: 'Visa' },
            { reply_id: 'visa_ca_super', title: 'Canada Super Visa', next_node_key: 'ask_citizenship', service_interest: 'Visa' },
            { reply_id: 'visa_in_evisa', title: 'India e-Visa', next_node_key: 'ask_citizenship', service_interest: 'Visa' },
            { reply_id: 'visa_oci', title: 'OCI Application', next_node_key: 'ask_citizenship', service_interest: 'Visa' },
            { reply_id: 'visa_us', title: 'US Visa (B1/B2)', next_node_key: 'ask_citizenship', service_interest: 'Visa' },
          ],
        },
      ],
    },
  },

  insurance_menu: {
    node_key: 'insurance_menu',
    node_type: 'send_list',
    config: {
      text: 'Choose a Canadian Travel Insurance plan:',
      footer_text: 'Type menu anytime to go back',
      button_label: 'Choose Plan',
      sections: [
        {
          title: 'Insurance Coverage',
          rows: [
            {
              reply_id: 'ins_super_visa',
              title: 'Super Visa Insurance',
              description: '$100,000+ CAD / 365 days',
              next_node_key: 'ask_dob',
              service_interest: 'Insurance',
            },
            {
              reply_id: 'ins_medical',
              title: 'Travel Medical',
              description: 'Emergency trip medical coverage',
              next_node_key: 'ask_dob',
              service_interest: 'Insurance',
            },
            {
              reply_id: 'ins_cancel',
              title: 'Trip Cancellation',
              description: 'Flight & package cancellation cover',
              next_node_key: 'ask_dob',
              service_interest: 'Insurance',
            },
            {
              reply_id: 'ins_visitor',
              title: 'Visitor Insurance',
              description: 'Visitors to Canada coverage',
              next_node_key: 'ask_dob',
              service_interest: 'Insurance',
            },
          ],
        },
      ],
    },
  },

  groups_cars_menu: {
    node_key: 'groups_cars_menu',
    node_type: 'send_list',
    config: {
      text: 'Select Corporate, Group, Wedding, Car Rental, or Deals:',
      footer_text: 'Type menu anytime to go back',
      button_label: 'Pick Service',
      sections: [
        {
          title: 'Specialty & Ground',
          rows: [
            { reply_id: 'grp_corporate', title: 'Corporate Booking', next_node_key: 'ask_origin', service_interest: 'Flight' },
            { reply_id: 'grp_wedding', title: 'Destination Wedding', next_node_key: 'ask_destination', service_interest: 'Holiday Package' },
            { reply_id: 'grp_group', title: 'Group Bookings', next_node_key: 'ask_origin', service_interest: 'Flight' },
            { reply_id: 'grp_car', title: 'Car Rental', next_node_key: 'ask_destination', service_interest: 'Holiday Package' },
            { reply_id: 'grp_deals', title: 'Travel Deals', next_node_key: 'ask_origin', service_interest: 'Flight' },
          ],
        },
      ],
    },
  },

  manage_menu: {
    node_key: 'manage_menu',
    node_type: 'send_list',
    config: {
      text: 'Manage an existing booking or check application status:',
      footer_text: 'Type menu anytime to go back',
      button_label: 'Booking Actions',
      sections: [
        {
          title: 'Post-Booking Support',
          rows: [
            { reply_id: 'mg_view', title: 'View Itinerary', next_node_key: 'ask_booking_ref', service_interest: 'Existing Booking' },
            { reply_id: 'mg_change', title: 'Flight Change', next_node_key: 'ask_booking_ref', service_interest: 'Existing Booking' },
            { reply_id: 'mg_cancel', title: 'Cancel Booking', next_node_key: 'ask_booking_ref', service_interest: 'Existing Booking' },
            { reply_id: 'mg_refund', title: 'Refund Tracking', next_node_key: 'ask_booking_ref', service_interest: 'Existing Booking' },
            { reply_id: 'mg_baggage', title: 'Extra Baggage', next_node_key: 'ask_booking_ref', service_interest: 'Existing Booking' },
            { reply_id: 'mg_seat', title: 'Seat Selection', next_node_key: 'ask_booking_ref', service_interest: 'Existing Booking' },
            { reply_id: 'mg_checkin', title: 'Online Check-in', next_node_key: 'ask_booking_ref', service_interest: 'Existing Booking' },
            { reply_id: 'mg_app_status', title: 'Application Status', next_node_key: 'ask_booking_ref', service_interest: 'Existing Booking' },
          ],
        },
      ],
    },
  },

  ask_origin: {
    node_key: 'ask_origin',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Which city or airport are you departing from? (e.g. Toronto YYZ or Vancouver YVR)',
      var_key: 'origin',
      next_node_key: 'ask_destination',
    },
  },

  ask_destination: {
    node_key: 'ask_destination',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Where would you like to travel to? (e.g. Delhi DEL, Amritsar ATQ, or Cancun)',
      var_key: 'destination',
      next_node_key: 'ask_dates',
    },
  },

  ask_multi_city: {
    node_key: 'ask_multi_city',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Share your multi-city legs & dates (e.g. YYZ to LHR on 2027-03-10, LHR to DEL on 2027-03-14):',
      var_key: 'dates',
      next_node_key: 'ask_passengers',
    },
  },

  ask_dates: {
    node_key: 'ask_dates',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Please enter your travel date(s) in YYYY-MM-DD format or natural language (e.g. 2027-03-15 to 2027-04-05):',
      var_key: 'dates',
      next_node_key: 'ask_passengers',
    },
  },

  ask_passengers: {
    node_key: 'ask_passengers',
    node_type: 'collect_input',
    config: {
      prompt_text: 'How many travellers / guests? (e.g. 2 adults)',
      var_key: 'passengers',
      next_node_key: 'summary_handoff',
    },
  },

  ask_citizenship: {
    node_key: 'ask_citizenship',
    node_type: 'collect_input',
    config: {
      prompt_text:
        'Which passport / citizenship does the applicant hold (Canada / India / Other), and what is the planned travel date?',
      var_key: 'visa_details',
      next_node_key: 'visa_summary',
    },
  },

  visa_summary: {
    node_key: 'visa_summary',
    node_type: 'send_message',
    config: {
      text: 'Thank you! Details noted: {{vars.visa_details}}. Note: Guruji Travel gives general document checklist guidance only (not legal immigration advice). A specialist/assistant will share your checklist right away.',
      next_node_key: 'done',
    },
  },

  ask_dob: {
    node_key: 'ask_dob',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Please share Traveller Date of Birth (YYYY-MM-DD) and desired coverage start & end dates:',
      var_key: 'insurance_details',
      next_node_key: 'insurance_summary',
    },
  },

  insurance_summary: {
    node_key: 'insurance_summary',
    node_type: 'send_message',
    config: {
      text: 'Got it! Insurance request: {{vars.insurance_details}}. Preparing your CAD insurance quote with zero-deductible options.',
      next_node_key: 'done',
    },
  },

  ask_booking_ref: {
    node_key: 'ask_booking_ref',
    node_type: 'collect_input',
    config: {
      prompt_text:
        'Please enter your Booking Reference (e.g. GJT-1001) and primary passenger Last Name for identity verification:',
      var_key: 'booking_verification',
      next_node_key: 'booking_summary',
    },
  },

  booking_summary: {
    node_key: 'booking_summary',
    node_type: 'send_message',
    config: {
      text: 'Verification received ({{vars.booking_verification}}). Checking your booking details now.',
      next_node_key: 'done',
    },
  },

  summary_handoff: {
    node_key: 'summary_handoff',
    node_type: 'send_message',
    config: {
      text: 'Thank you! 🙏 We have received your query (From {{vars.origin}} to {{vars.destination}}, Dates: {{vars.dates}}, Travellers: {{vars.passengers}}). Our team will connect with you shortly with the best available price!',
      next_node_key: 'done',
    },
  },

  done: {
    node_key: 'done',
    node_type: 'end',
    config: {},
  },
};

// Build a fast lookup map of reply_id -> option metadata across all list & button nodes
const REPLY_ID_INDEX = new Map();
for (const node of Object.values(GURUJI_FLOW_NODES)) {
  if (node.node_type === 'send_list') {
    for (const sec of node.config.sections || []) {
      for (const row of sec.rows || []) {
        REPLY_ID_INDEX.set(row.reply_id, { ...row, parentNodeKey: node.node_key });
      }
    }
  } else if (node.node_type === 'send_buttons') {
    for (const btn of node.config.buttons || []) {
      REPLY_ID_INDEX.set(btn.reply_id, { ...btn, parentNodeKey: node.node_key });
    }
  }
}

export function isWhatsAppFlowEnabled() {
  return flowEnabled;
}

export function setWhatsAppFlowEnabled(enabled) {
  flowEnabled = Boolean(enabled);
  return flowEnabled;
}

export function isStrictButtonMode() {
  return strictButtonMode;
}

export function setStrictButtonMode(enabled) {
  strictButtonMode = Boolean(enabled);
  return strictButtonMode;
}

export function getWhatsAppFlowOverview() {
  const now = Date.now();
  const sessions = [];
  for (const [phoneKey, sess] of activeSessions.entries()) {
    if (now - sess.updatedAt <= FLOW_SESSION_TTL_MS) {
      sessions.push({
        phoneKey,
        nodeKey: sess.nodeKey,
        selectedOption: sess.selectedOption || null,
        serviceInterest: sess.serviceInterest || null,
        vars: sess.vars || {},
        updatedAt: new Date(sess.updatedAt).toISOString(),
      });
    }
  }
  return {
    enabled: flowEnabled,
    strictButtonMode,
    flow: GURUJI_FLOW_CONFIG,
    nodeCount: Object.keys(GURUJI_FLOW_NODES).length,
    nodes: GURUJI_FLOW_NODES,
    activeSessionsCount: sessions.length,
    activeSessions: sessions.slice(-20),
  };
}

export function clearWhatsAppFlowSession(phoneDigits) {
  const key = normalizePhoneKey(phoneDigits);
  if (key) activeSessions.delete(key);
}

function normalizePhoneKey(phoneDigits) {
  const digits = String(phoneDigits || '').replace(/[^\d]/g, '');
  return digits.slice(-10) || digits;
}

function interpolateTemplate(template, vars = {}) {
  return String(template || '').replace(/\{\{\s*vars\.([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => {
    const val = vars[k];
    return val ? String(val).trim() : 'N/A';
  });
}

function matchesTriggerKeyword(textBody) {
  const clean = String(textBody || '').trim().toLowerCase();
  if (!clean) return false;
  // Exact short greeting or explicit "menu" always triggers
  if (/^(hi|hello|hey|menu|start|namaste|sat\s*sri\s*akal|help)[!.\s]*$/i.test(clean)) {
    return true;
  }
  // Short first-touch keyword check (avoid hijacking long detailed customer questions unless they ask for menu)
  if (clean.length <= 45) {
    return GURUJI_FLOW_CONFIG.trigger_config.keywords.some((kw) => {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(clean);
    });
  }
  return /\bmenu\b/i.test(clean);
}

/**
 * Build Meta WhatsApp Cloud API payload for a flow node.
 */
export function buildWhatsAppFlowMessage(nodeKey, vars = {}) {
  const node = GURUJI_FLOW_NODES[nodeKey];
  if (!node || node.node_type === 'end') return null;

  if (node.node_type === 'send_list') {
    const interactive = {
      type: 'list',
      body: { text: String(node.config.text || '').slice(0, 1024) },
      action: {
        button: String(node.config.button_label || 'Select').slice(0, 20),
        sections: (node.config.sections || []).map((sec) => ({
          title: String(sec.title || 'Options').slice(0, 24),
          rows: (sec.rows || []).slice(0, 10).map((row) => ({
            id: String(row.reply_id).slice(0, 200),
            title: String(row.title).slice(0, 24),
            ...(row.description ? { description: String(row.description).slice(0, 72) } : {}),
          })),
        })),
      },
    };
    if (node.config.header_text) {
      interactive.header = { type: 'text', text: String(node.config.header_text).slice(0, 60) };
    }
    if (node.config.footer_text) {
      interactive.footer = { text: String(node.config.footer_text).slice(0, 60) };
    }
    return {
      kind: 'interactive',
      nodeKey,
      interactive,
      logText: `[Flow List: ${nodeKey}] ${node.config.text}`,
    };
  }

  if (node.node_type === 'send_buttons') {
    const interactive = {
      type: 'button',
      body: { text: String(node.config.text || '').slice(0, 1024) },
      action: {
        buttons: (node.config.buttons || []).slice(0, 3).map((btn) => ({
          type: 'reply',
          reply: {
            id: String(btn.reply_id).slice(0, 256),
            title: String(btn.title).slice(0, 20),
          },
        })),
      },
    };
    if (node.config.footer_text) {
      interactive.footer = { text: String(node.config.footer_text).slice(0, 60) };
    }
    return {
      kind: 'interactive',
      nodeKey,
      interactive,
      logText: `[Flow Buttons: ${nodeKey}] ${node.config.text}`,
    };
  }

  if (node.node_type === 'collect_input') {
    const text = interpolateTemplate(node.config.prompt_text, vars);
    return {
      kind: 'text',
      nodeKey,
      text,
      logText: text,
    };
  }

  if (node.node_type === 'send_message') {
    const text = interpolateTemplate(node.config.text, vars);
    return {
      kind: 'text',
      nodeKey,
      text,
      logText: text,
    };
  }

  return null;
}

/**
 * Evaluate an incoming customer WhatsApp message against the active Guruji Travel Flow.
 *
 * Returns:
 *   { handled: false } if message should fall through to MAYA AI conversational advisor
 *   { handled: true, outbound, completed, leadUpdate, summaryNote, nodeKey }
 */
export function processWhatsAppFlowTurn({
  phoneDigits,
  textBody = '',
  interactiveReplyId = '',
  interactiveTitle = '',
  isFirstInbound = false,
} = {}) {
  if (!flowEnabled) return { handled: false };
  const phoneKey = normalizePhoneKey(phoneDigits);
  if (!phoneKey) return { handled: false };

  const now = Date.now();
  let session = activeSessions.get(phoneKey) || null;
  if (session && now - session.updatedAt > FLOW_SESSION_TTL_MS) {
    activeSessions.delete(phoneKey);
    session = null;
  }

  const cleanText = String(textBody || '').trim();
  const cleanReplyId = String(interactiveReplyId || '').trim();

  // 1. Explicit "menu" reset from anywhere
  if (!cleanReplyId && /^menu[!.\s]*$/i.test(cleanText)) {
    activeSessions.set(phoneKey, {
      nodeKey: 'main_menu',
      vars: {},
      selectedOption: null,
      serviceInterest: null,
      updatedAt: now,
    });
    return {
      handled: true,
      nodeKey: 'main_menu',
      completed: false,
      outbound: buildWhatsAppFlowMessage('main_menu', {}),
    };
  }

  // 2. Interactive List or Button tap (works even if session expired!)
  if (cleanReplyId && REPLY_ID_INDEX.has(cleanReplyId)) {
    const option = REPLY_ID_INDEX.get(cleanReplyId);
    const nextKey = option.next_node_key;
    const prevVars = session?.vars ? { ...session.vars } : {};
    prevVars.selected_service = option.title || interactiveTitle || cleanReplyId;
    const nextSession = {
      nodeKey: nextKey,
      vars: prevVars,
      selectedOption: option.title || interactiveTitle || cleanReplyId,
      serviceInterest: option.service_interest || session?.serviceInterest || 'Flight',
      updatedAt: now,
    };
    activeSessions.set(phoneKey, nextSession);
    return {
      handled: true,
      nodeKey: nextKey,
      completed: false,
      outbound: buildWhatsAppFlowMessage(nextKey, nextSession.vars),
      leadUpdate: {
        service_interest: mapCrmServiceInterest(nextSession.serviceInterest),
      },
    };
  }

  // 3. Active collect_input step — capture customer's answer and advance
  if (session && GURUJI_FLOW_NODES[session.nodeKey]?.node_type === 'collect_input' && cleanText) {
    const currentNode = GURUJI_FLOW_NODES[session.nodeKey];
    const varKey = currentNode.config.var_key;
    const nextKey = currentNode.config.next_node_key;
    const nextVars = { ...(session.vars || {}), [varKey]: cleanText };
    const nextNode = GURUJI_FLOW_NODES[nextKey];

    if (!nextNode || nextNode.node_type === 'end') {
      activeSessions.delete(phoneKey);
      return { handled: false };
    }

    const isTerminal = nextNode.node_type === 'send_message' && nextNode.config.next_node_key === 'done';
    if (isTerminal) {
      activeSessions.delete(phoneKey);
    } else {
      activeSessions.set(phoneKey, {
        ...session,
        nodeKey: nextKey,
        vars: nextVars,
        updatedAt: now,
      });
    }

    const outbound = buildWhatsAppFlowMessage(nextKey, nextVars);
    const route =
      nextVars.origin && nextVars.destination
        ? `${nextVars.origin} to ${nextVars.destination}`
        : nextVars.destination || nextVars.origin || null;

    return {
      handled: true,
      nodeKey: nextKey,
      completed: isTerminal,
      outbound,
      vars: nextVars,
      leadUpdate: {
        service_interest: mapCrmServiceInterest(session.serviceInterest),
        ...(route ? { route_or_destination: route.slice(0, 140) } : {}),
        ...(nextVars.dates ? { travel_month: nextVars.dates.slice(0, 80) } : {}),
      },
      summaryNote: isTerminal
        ? `[WhatsApp Flow Completed — ${session.selectedOption || session.serviceInterest || 'Travel'}]\n${Object.entries(nextVars)
            .map(([k, v]) => `• ${k}: ${v}`)
            .join('\n')}`
        : null,
    };
  }

  // 4. In strict button-only mode, NEVER let AI jump in between menu steps
  if (strictButtonMode) {
    if (session && ['send_list', 'send_buttons'].includes(GURUJI_FLOW_NODES[session.nodeKey]?.node_type)) {
      activeSessions.set(phoneKey, { ...session, updatedAt: now });
      return {
        handled: true,
        nodeKey: session.nodeKey,
        completed: false,
        outbound: buildWhatsAppFlowMessage(session.nodeKey, session.vars || {}),
      };
    }
    // No active session (new OR returning customer) -> always start from main_menu buttons/list
    activeSessions.set(phoneKey, {
      nodeKey: 'main_menu',
      vars: {},
      selectedOption: null,
      serviceInterest: null,
      updatedAt: now,
    });
    return {
      handled: true,
      nodeKey: 'main_menu',
      completed: false,
      outbound: buildWhatsAppFlowMessage('main_menu', {}),
    };
  }

  // 5. Fallback (only when strictButtonMode is disabled): First inbound OR trigger keyword
  if (!session && (isFirstInbound || matchesTriggerKeyword(cleanText))) {
    activeSessions.set(phoneKey, {
      nodeKey: 'main_menu',
      vars: {},
      selectedOption: null,
      serviceInterest: null,
      updatedAt: now,
    });
    return {
      handled: true,
      nodeKey: 'main_menu',
      completed: false,
      outbound: buildWhatsAppFlowMessage('main_menu', {}),
    };
  }

  return { handled: false };
}

function mapCrmServiceInterest(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('visa')) return 'Visa';
  if (s.includes('hotel')) return 'Hotel';
  if (s.includes('package') || s.includes('holiday') || s.includes('resort') || s.includes('wedding')) {
    return 'Holiday Package';
  }
  return 'Flight';
}
