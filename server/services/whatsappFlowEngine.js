/**
 * Guruji Travel Simple 4-Service WhatsApp Button/List Flow Engine
 *
 * Strict Button-Only Mode (zero AI interruption):
 *   1. ✈️ Flight Booking  -> One Way / Round Trip -> Flying from and to? -> Travel dates? -> How many people? -> Closing
 *   2. 🌍 Tour Packages   -> Where would you like to go? -> When are you planning to travel? -> How many people? -> Closing
 *   3. 🛂 Visa Services   -> Visitor Visa / Super Visa / Other Visa -> Applying from? -> Visiting? -> Closing
 *   4. 📋 Existing Booking -> Check Status / Change / Cancel / Talk to Agent -> Share booking details -> Closing
 *
 * Never intercepts Owner WhatsApp Mode (Pankaj Ji / Avadh Ji).
 */

const FLOW_SESSION_TTL_MS = 45 * 60 * 1000;

let flowEnabled = true;
let strictButtonMode = true;
const activeSessions = new Map(); // tail10 -> { nodeKey, vars, selectedOption, serviceInterest, updatedAt }

export const GURUJI_FLOW_CONFIG = {
  id: 'guruji_travel_simple_button_flow',
  name: 'Guruji Travel Simple Button Flow',
  description: 'Simple 4-service WhatsApp button flow: Flight Booking, Tour Packages, Visa Services, Existing Booking.',
  status: 'active',
  trigger_type: 'all_customer_messages',
  trigger_config: {
    keywords: ['hi', 'hello', 'menu', 'travel', 'flight', 'tour', 'visa', 'booking', 'namaste', 'sat sri akal'],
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
      text: "Hello! 👋 Welcome to Guruji Travel.\n\nLet's make your travel easy and stress-free!\n\nPlease choose a service:",
      button_label: 'Choose Service',
      sections: [
        {
          title: 'Services',
          rows: [
            {
              reply_id: 'srv_flight',
              title: '✈️ Flight Booking',
              next_node_key: 'flight_trip_type',
              service_interest: 'Flight',
            },
            {
              reply_id: 'srv_tour',
              title: '🌍 Tour Packages',
              next_node_key: 'tour_where',
              service_interest: 'Holiday Package',
            },
            {
              reply_id: 'srv_visa',
              title: '🛂 Visa Services',
              next_node_key: 'visa_type',
              service_interest: 'Visa',
            },
            {
              reply_id: 'srv_existing',
              title: '📋 Existing Booking',
              next_node_key: 'existing_type',
              service_interest: 'Existing Booking',
            },
          ],
        },
      ],
    },
  },

  // ✈️ Flight Booking
  flight_trip_type: {
    node_key: 'flight_trip_type',
    node_type: 'send_buttons',
    config: {
      text: 'One Way or Round Trip?',
      buttons: [
        { reply_id: 'fl_one_way', title: 'One Way', next_node_key: 'flight_route', service_interest: 'Flight' },
        { reply_id: 'fl_round_trip', title: 'Round Trip', next_node_key: 'flight_route', service_interest: 'Flight' },
      ],
    },
  },
  flight_route: {
    node_key: 'flight_route',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Flying from and to?',
      var_key: 'route',
      next_node_key: 'flight_dates',
    },
  },
  flight_dates: {
    node_key: 'flight_dates',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Travel dates?',
      var_key: 'dates',
      next_node_key: 'flight_people',
    },
  },
  flight_people: {
    node_key: 'flight_people',
    node_type: 'collect_input',
    config: {
      prompt_text: 'How many people?',
      var_key: 'people',
      next_node_key: 'closing',
    },
  },

  // 🌍 Tour Packages
  tour_where: {
    node_key: 'tour_where',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Where would you like to go?',
      var_key: 'destination',
      next_node_key: 'tour_when',
    },
  },
  tour_when: {
    node_key: 'tour_when',
    node_type: 'collect_input',
    config: {
      prompt_text: 'When are you planning to travel?',
      var_key: 'dates',
      next_node_key: 'tour_people',
    },
  },
  tour_people: {
    node_key: 'tour_people',
    node_type: 'collect_input',
    config: {
      prompt_text: 'How many people?',
      var_key: 'people',
      next_node_key: 'closing',
    },
  },

  // 🛂 Visa Services
  visa_type: {
    node_key: 'visa_type',
    node_type: 'send_buttons',
    config: {
      text: 'Which visa do you need?',
      buttons: [
        { reply_id: 'visa_visitor', title: 'Visitor Visa', next_node_key: 'visa_from', service_interest: 'Visa' },
        { reply_id: 'visa_super', title: 'Super Visa', next_node_key: 'visa_from', service_interest: 'Visa' },
        { reply_id: 'visa_other', title: 'Other Visa', next_node_key: 'visa_from', service_interest: 'Visa' },
      ],
    },
  },
  visa_from: {
    node_key: 'visa_from',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Which country are you applying from?',
      var_key: 'applying_from',
      next_node_key: 'visa_to',
    },
  },
  visa_to: {
    node_key: 'visa_to',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Which country are you visiting?',
      var_key: 'visiting_country',
      next_node_key: 'closing',
    },
  },

  // 📋 Existing Booking
  existing_type: {
    node_key: 'existing_type',
    node_type: 'send_buttons',
    config: {
      text: 'Please select your request:',
      buttons: [
        { reply_id: 'ex_status', title: 'Check Status', next_node_key: 'existing_details', service_interest: 'Existing Booking' },
        { reply_id: 'ex_change', title: 'Change / Cancel', next_node_key: 'existing_details', service_interest: 'Existing Booking' },
        { reply_id: 'ex_agent', title: 'Talk to Agent', next_node_key: 'existing_details', service_interest: 'Existing Booking' },
      ],
    },
  },
  existing_details: {
    node_key: 'existing_details',
    node_type: 'collect_input',
    config: {
      prompt_text: 'Please share your booking details.',
      var_key: 'booking_details',
      next_node_key: 'closing',
    },
  },

  // Closing Message
  closing: {
    node_key: 'closing',
    node_type: 'send_message',
    config: {
      text: 'Thank you! Our team will get back to you shortly. 😊',
      next_node_key: 'done',
    },
  },

  done: {
    node_key: 'done',
    node_type: 'end',
    config: {},
  },
};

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

const CLOSING_PREFIX = 'Thank you so much for reaching out to Guruji Travel!';

function buildClosingSummaryMessage(vars = {}, serviceInterest = '') {
  const s = String(serviceInterest || vars.service || '').toLowerCase();

  if (s.includes('visa')) {
    const lines = [
      `${CLOSING_PREFIX} 😊🛂`,
      '',
      'Here is a quick summary of your enquiry:',
      `• Service: Visa Services${vars.selection ? ` (${vars.selection})` : ''}`,
      vars.applying_from ? `• Applying From: ${vars.applying_from}` : null,
      vars.visiting_country ? `• Visiting Country: ${vars.visiting_country}` : null,
      '',
      'Our team is reviewing your visa enquiry and will get back to you shortly to guide you step by step. We truly appreciate your trust in Guruji Travel! 🙏',
    ];
    return lines.filter((l) => l !== null).join('\n');
  }

  if (s.includes('existing') || s.includes('booking')) {
    const lines = [
      `${CLOSING_PREFIX} 😊📋`,
      '',
      'Here is a quick summary of your request:',
      `• Service: Existing Booking${vars.selection ? ` (${vars.selection})` : ''}`,
      vars.booking_details ? `• Details: ${vars.booking_details}` : null,
      '',
      'Our support team is checking your booking right away and will get back to you shortly. Thank you for travelling with Guruji Travel! 🙏',
    ];
    return lines.filter((l) => l !== null).join('\n');
  }

  if (s.includes('package') || s.includes('tour')) {
    const lines = [
      `${CLOSING_PREFIX} 😊🌍`,
      '',
      'Here is a quick summary of your enquiry:',
      '• Service: Tour Packages',
      vars.destination ? `• Destination: ${vars.destination}` : null,
      vars.dates ? `• Travel Dates: ${vars.dates}` : null,
      vars.people ? `• Travellers: ${vars.people}` : null,
      '',
      'Our travel specialist is reviewing your request and will get back to you shortly with the best package options. We truly appreciate your trust in Guruji Travel! 🙏',
    ];
    return lines.filter((l) => l !== null).join('\n');
  }

  // Flight Booking (default)
  const lines = [
    `${CLOSING_PREFIX} 😊✈️`,
    '',
    'Here is a quick summary of your enquiry:',
    `• Service: Flight Booking${vars.selection ? ` (${vars.selection})` : ''}`,
    vars.route ? `• Route: ${vars.route}` : null,
    vars.dates ? `• Travel Dates: ${vars.dates}` : null,
    vars.people ? `• Travellers: ${vars.people}` : null,
    '',
    'Our travel specialist is reviewing your request and will get back to you shortly with the best available options. We truly appreciate your trust in Guruji Travel! 🙏',
  ];
  return lines.filter((l) => l !== null).join('\n');
}

function isClosingMessageText(txt) {
  const clean = String(txt || '').trim();
  return clean.startsWith(CLOSING_PREFIX) || clean === GURUJI_FLOW_NODES.closing.config.text;
}

export function buildWhatsAppFlowMessage(nodeKey, vars = {}, serviceInterest = '') {
  const node = GURUJI_FLOW_NODES[nodeKey];
  if (!node || node.node_type === 'end') return null;

  if (nodeKey === 'closing') {
    const text = buildClosingSummaryMessage(vars, serviceInterest);
    return { kind: 'text', nodeKey, text, logText: text };
  }

  if (node.node_type === 'send_list') {
    const interactive = {
      type: 'list',
      body: { text: String(node.config.text || '').slice(0, 1024) },
      action: {
        button: String(node.config.button_label || 'Choose Service').slice(0, 20),
        sections: (node.config.sections || []).map((sec) => ({
          title: String(sec.title || 'Services').slice(0, 24),
          rows: (sec.rows || []).slice(0, 10).map((row) => ({
            id: String(row.reply_id).slice(0, 200),
            title: String(row.title).slice(0, 24),
            ...(row.description ? { description: String(row.description).slice(0, 72) } : {}),
          })),
        })),
      },
    };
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
    return {
      kind: 'interactive',
      nodeKey,
      interactive,
      logText: `[Flow Buttons: ${nodeKey}] ${node.config.text}`,
    };
  }

  if (node.node_type === 'collect_input') {
    const text = String(node.config.prompt_text || '');
    return { kind: 'text', nodeKey, text, logText: text };
  }

  if (node.node_type === 'send_message') {
    const text = String(node.config.text || '');
    return { kind: 'text', nodeKey, text, logText: text };
  }

  return null;
}

function hydrateSessionFromHistory(history = [], now = Date.now()) {
  if (!Array.isArray(history) || history.length === 0) return null;

  // Check freshness of the latest message in history (45 min TTL)
  const lastMsg = history[history.length - 1];
  if (lastMsg?.created_at) {
    const lastMs = Date.parse(lastMsg.created_at);
    if (!Number.isNaN(lastMs) && now - lastMs > FLOW_SESSION_TTL_MS) return null;
  }

  // Find the most recent flow boundary (closing or main_menu)
  let startIdx = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role !== 'assistant') continue;
    const content = String(m.content || '').trim();
    if (isClosingMessageText(content)) {
      return null;
    }
    if (content.startsWith('[Flow List: main_menu]')) {
      startIdx = i;
      break;
    }
  }

  let nodeKey = null;
  let serviceInterest = null;
  let selectedOption = null;
  const vars = {};

  const matchNodeFromAssistantText = (txt, currentService) => {
    const clean = String(txt || '').trim();
    const listMatch = clean.match(/^\[Flow List:\s*([a-z0-9_]+)\]/i);
    if (listMatch && GURUJI_FLOW_NODES[listMatch[1]]) return listMatch[1];
    const btnMatch = clean.match(/^\[Flow Buttons:\s*([a-z0-9_]+)\]/i);
    if (btnMatch && GURUJI_FLOW_NODES[btnMatch[1]]) return btnMatch[1];
    if (clean === 'Flying from and to?') return 'flight_route';
    if (clean === 'Travel dates?') return 'flight_dates';
    if (clean === 'Where would you like to go?') return 'tour_where';
    if (clean === 'When are you planning to travel?') return 'tour_when';
    if (clean === 'How many people?') {
      return currentService === 'Holiday Package' ? 'tour_people' : 'flight_people';
    }
    if (clean === 'Which country are you applying from?') return 'visa_from';
    if (clean === 'Which country are you visiting?') return 'visa_to';
    if (clean === 'Please share your booking details.') return 'existing_details';
    if (isClosingMessageText(clean)) return 'done';
    return null;
  };

  for (let i = startIdx; i < history.length; i++) {
    const m = history[i];
    const content = String(m.content || '').trim();
    if (!content) continue;

    if (m.role === 'assistant') {
      const detected = matchNodeFromAssistantText(content, serviceInterest);
      if (detected === 'done') return null;
      if (detected) {
        nodeKey = detected;
        if (detected.startsWith('flight_')) serviceInterest = 'Flight';
        else if (detected.startsWith('tour_')) serviceInterest = 'Holiday Package';
        else if (detected.startsWith('visa_')) serviceInterest = 'Visa';
        else if (detected.startsWith('existing_')) serviceInterest = 'Existing Booking';
      }
    } else if (m.role === 'user') {
      if (nodeKey === 'main_menu') {
        vars.service = content;
        selectedOption = content;
        if (/flight/i.test(content)) serviceInterest = 'Flight';
        else if (/tour|package/i.test(content)) serviceInterest = 'Holiday Package';
        else if (/visa/i.test(content)) serviceInterest = 'Visa';
        else if (/existing|booking/i.test(content)) serviceInterest = 'Existing Booking';
      } else if (nodeKey && ['flight_trip_type', 'visa_type', 'existing_type'].includes(nodeKey)) {
        vars.selection = content;
        selectedOption = content;
      } else if (nodeKey && GURUJI_FLOW_NODES[nodeKey]?.node_type === 'collect_input') {
        const varKey = GURUJI_FLOW_NODES[nodeKey].config.var_key;
        vars[varKey] = content;
      }
    }
  }

  if (!nodeKey || nodeKey === 'done') return null;
  return {
    nodeKey,
    vars,
    selectedOption,
    serviceInterest,
    updatedAt: now,
  };
}

export function processWhatsAppFlowTurn({
  phoneDigits,
  textBody = '',
  interactiveReplyId = '',
  interactiveTitle = '',
  history = [],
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
  // Serverless-safe hydration: reconstruct session from Supabase whatsapp_messages history on cold containers
  if (!session && Array.isArray(history) && history.length > 0) {
    session = hydrateSessionFromHistory(history, now);
    if (session) activeSessions.set(phoneKey, session);
  }

  const cleanText = String(textBody || '').trim();
  const cleanReplyId = String(interactiveReplyId || '').trim();

  // 1. Explicit "menu" reset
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
      outbound: buildWhatsAppFlowMessage('main_menu'),
    };
  }

  // 2. Interactive List or Button tap
  if (cleanReplyId && REPLY_ID_INDEX.has(cleanReplyId)) {
    const option = REPLY_ID_INDEX.get(cleanReplyId);
    const nextKey = option.next_node_key;
    const prevVars = session?.vars ? { ...session.vars } : {};
    if (option.parentNodeKey === 'main_menu') {
      prevVars.service = option.title || interactiveTitle || cleanReplyId;
    } else {
      prevVars.selection = option.title || interactiveTitle || cleanReplyId;
    }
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
      outbound: buildWhatsAppFlowMessage(nextKey),
      leadUpdate: {
        service_interest: mapCrmServiceInterest(nextSession.serviceInterest),
      },
    };
  }

  // 3. Active collect_input step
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

    const route =
      nextVars.route ||
      nextVars.destination ||
      (nextVars.applying_from && nextVars.visiting_country
        ? `${nextVars.applying_from} -> ${nextVars.visiting_country}`
        : null);

    return {
      handled: true,
      nodeKey: nextKey,
      completed: isTerminal,
      outbound: buildWhatsAppFlowMessage(nextKey, nextVars, session.serviceInterest),
      vars: nextVars,
      leadUpdate: {
        service_interest: mapCrmServiceInterest(session.serviceInterest),
        ...(route ? { route_or_destination: route.slice(0, 140) } : {}),
        ...(nextVars.dates ? { travel_month: nextVars.dates.slice(0, 80) } : {}),
      },
      summaryNote: isTerminal
        ? `[WhatsApp Flow — ${nextVars.service || session.selectedOption || session.serviceInterest}]\n${Object.entries(nextVars)
            .map(([k, v]) => `• ${k}: ${v}`)
            .join('\n')}`
        : null,
    };
  }

  // 4. Strict Button-Only Mode: never let AI jump in
  if (strictButtonMode) {
    if (session && ['send_list', 'send_buttons'].includes(GURUJI_FLOW_NODES[session.nodeKey]?.node_type)) {
      activeSessions.set(phoneKey, { ...session, updatedAt: now });
      return {
        handled: true,
        nodeKey: session.nodeKey,
        completed: false,
        outbound: buildWhatsAppFlowMessage(session.nodeKey),
      };
    }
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
      outbound: buildWhatsAppFlowMessage('main_menu'),
    };
  }

  return { handled: false };
}

function mapCrmServiceInterest(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('visa')) return 'Visa';
  if (s.includes('package') || s.includes('tour')) return 'Holiday Package';
  return 'Flight';
}
