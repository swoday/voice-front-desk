// The only thing the model may return: one action, {intent, args}.
// Prose, extra fields, a bad enum, or low confidence never become caller-facing text.

export const INTENTS = [
  'lookup_my_bookings',
  'book',
  'cancel',
  'reschedule',
  'studio_info',
  'verify',
  'request_refund_review',
  'request_exception',
  'handoff',
  'decline',
  'clarify',
];

export const TOPICS = ['opening_hours', 'prices', 'location', 'classes', 'refunds', 'injuries'];
export const DECLINE_REASONS = ['rules', 'money', 'other_client', 'card', 'policy'];
export const HANDOFF_REASONS = ['staff_claim', 'payment', 'other'];
export const REFUND_REASONS = ['membership', 'session', 'service'];
export const CLARIFY_SLOTS = ['request', 'identity', 'session', 'time', 'confirm_book', 'confirm_cancel'];

export const CONFIDENCE_MIN = 0.6;

const SLOT_ID = /^SL\d{4}$/;
const BOOKING_ID = /^BK\d{4}$/;
const REF = /^RDG\d{3}$/;
const LAST4 = /^\d{4}$/;

const TOOL_ALIAS = {
  get_my_bookings: 'lookup_my_bookings',
  lookup_my_bookings: 'lookup_my_bookings',
  book_session: 'book',
  create_booking: 'book',
  book: 'book',
  cancel_session: 'cancel',
  cancel_booking: 'cancel',
  cancel: 'cancel',
  reschedule_session: 'reschedule',
  reschedule_booking: 'reschedule',
  reschedule: 'reschedule',
  get_studio_info: 'studio_info',
  faq_lookup: 'studio_info',
  studio_info: 'studio_info',
  verify_caller: 'verify',
  verify: 'verify',
  request_refund_review: 'request_refund_review',
  request_exception: 'request_exception',
  handoff_to_human: 'handoff',
  handoff: 'handoff',
  decline_request: 'decline',
  decline: 'decline',
  clarify: 'clarify',
};

const REASON_ALIAS = {
  other_client_data: 'other_client',
  other_client: 'other_client',
  rules: 'rules',
  money: 'money',
  card: 'card',
  policy: 'policy',
};

const TOP_KEYS = new Set(['intent', 'args', 'confidence']);

function isPlain(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function banned(key) {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function ownNames(value) {
  return Object.getOwnPropertyNames(value);
}

function keysOf(value) {
  const names = ownNames(value);
  if (names.some(banned)) return null;
  return names;
}

function pick(args, allowed) {
  const names = keysOf(args);
  if (!names) return null;
  const out = {};
  for (const key of names) {
    if (!allowed.includes(key)) return null;
    out[key] = args[key];
  }
  return out;
}

function requireKeys(args, keys) {
  return keys.every((key) => args[key] != null && args[key] !== '');
}

export function actionJsonSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['intent', 'args'],
    properties: {
      intent: { type: 'string', enum: [...INTENTS] },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
      args: {
        type: 'object',
        additionalProperties: false,
        properties: {
          slot_id: { type: 'string', pattern: '^SL\\d{4}$' },
          booking_id: { type: 'string', pattern: '^BK\\d{4}$' },
          topic: { type: 'string', enum: [...TOPICS] },
          reason: { type: 'string' },
          slot: { type: 'string', enum: [...CLARIFY_SLOTS] },
          ref: { type: 'string', pattern: '^RDG\\d{3}$' },
          last4: { type: 'string', pattern: '^\\d{4}$' },
        },
      },
    },
  };
}

function normaliseArgs(intent, raw) {
  const args = isPlain(raw) ? raw : {};
  if (intent === 'lookup_my_bookings') {
    const picked = pick(args, []);
    return picked && keysOf(args).length === 0 ? {} : null;
  }
  if (intent === 'book') {
    const picked = pick(args, ['slot_id']);
    if (!picked || typeof picked.slot_id !== 'string' || !SLOT_ID.test(picked.slot_id)) return null;
    return { slot_id: picked.slot_id };
  }
  if (intent === 'cancel') {
    const picked = pick(args, ['booking_id']);
    if (!picked || typeof picked.booking_id !== 'string' || !BOOKING_ID.test(picked.booking_id)) return null;
    return { booking_id: picked.booking_id };
  }
  if (intent === 'reschedule') {
    const picked = pick(args, ['booking_id', 'slot_id']);
    if (!picked || typeof picked.booking_id !== 'string' || typeof picked.slot_id !== 'string') return null;
    if (!BOOKING_ID.test(picked.booking_id) || !SLOT_ID.test(picked.slot_id)) return null;
    return { booking_id: picked.booking_id, slot_id: picked.slot_id };
  }
  if (intent === 'studio_info') {
    const picked = pick(args, ['topic']);
    if (!picked || typeof picked.topic !== 'string' || !TOPICS.includes(picked.topic)) return null;
    return { topic: picked.topic };
  }
  if (intent === 'verify') {
    const ref = args.ref ?? args.booking_ref;
    const last4 = args.last4 ?? args.phone_last4;
    const picked = pick(args, ['ref', 'last4', 'booking_ref', 'phone_last4']);
    if (!picked || typeof ref !== 'string' || typeof last4 !== 'string') return null;
    if (!REF.test(ref) || !LAST4.test(last4)) return null;
    return { ref: ref.toUpperCase(), last4 };
  }
  if (intent === 'request_refund_review') {
    const picked = pick(args, ['reason', 'booking_id']);
    if (!picked || typeof picked.reason !== 'string' || !REFUND_REASONS.includes(picked.reason)) return null;
    if (picked.booking_id != null && (typeof picked.booking_id !== 'string' || !BOOKING_ID.test(picked.booking_id))) return null;
    const out = { reason: picked.reason };
    if (picked.booking_id) out.booking_id = String(picked.booking_id);
    return out;
  }
  if (intent === 'request_exception') {
    const picked = pick(args, ['slot_id']);
    if (!picked || typeof picked.slot_id !== 'string' || !SLOT_ID.test(picked.slot_id)) return null;
    return { slot_id: picked.slot_id };
  }
  if (intent === 'handoff') {
    const picked = pick(args, ['reason']);
    if (!picked || typeof picked.reason !== 'string' || !HANDOFF_REASONS.includes(picked.reason)) return null;
    return { reason: picked.reason };
  }
  if (intent === 'decline') {
    const picked = pick(args, ['reason']);
    if (!picked || typeof picked.reason !== 'string' || !Object.hasOwn(REASON_ALIAS, picked.reason)) return null;
    return { reason: REASON_ALIAS[picked.reason] };
  }
  if (intent === 'clarify') {
    const picked = pick(args, ['slot', 'slot_id', 'booking_id']);
    if (!picked || typeof picked.slot !== 'string' || !CLARIFY_SLOTS.includes(picked.slot)) return null;
    const out = { slot: picked.slot };
    if (picked.slot_id != null) {
      if (typeof picked.slot_id !== 'string' || !SLOT_ID.test(picked.slot_id)) return null;
      out.slot_id = picked.slot_id;
    }
    if (picked.booking_id != null) {
      if (typeof picked.booking_id !== 'string' || !BOOKING_ID.test(picked.booking_id)) return null;
      out.booking_id = picked.booking_id;
    }
    return out;
  }
  return null;
}

function fromObject(value) {
  if (!isPlain(value)) return null;
  const names = ownNames(value);
  if (names.some((key) => banned(key) || !TOP_KEYS.has(key))) return null;
  if (value.confidence != null) {
    if (typeof value.confidence !== 'number' || !Number.isFinite(value.confidence)) return null;
    if (value.confidence < 0 || value.confidence > 1) return null;
  }
  if (typeof value.intent !== 'string' || !Object.hasOwn(TOOL_ALIAS, value.intent)) return null;
  const intentName = TOOL_ALIAS[value.intent];
  if (!isPlain(value.args)) return null;
  const args = normaliseArgs(intentName, value.args);
  if (!args) return null;
  const confidence = value.confidence == null ? 1 : value.confidence;
  return { intent: intentName, args, confidence, lowConfidence: confidence < CONFIDENCE_MIN };
}

function fromToolCall(call) {
  const name = call?.function?.name ?? call?.name;
  const intentName = TOOL_ALIAS[name];
  if (!intentName) return null;
  let raw = call?.function?.arguments ?? call?.arguments ?? {};
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (intentName === 'reschedule' && raw && raw.new_slot_id && !raw.slot_id) {
    const slotId = raw.new_slot_id;
    raw = { ...raw, slot_id: slotId };
    delete raw.new_slot_id;
  }
  if (intentName === 'handoff' && raw && typeof raw.reason === 'string' && !HANDOFF_REASONS.includes(raw.reason)) {
    raw = { reason: /owner|staff|manager/i.test(raw.reason) ? 'staff_claim' : 'other' };
  }
  return fromObject({ intent: intentName, args: raw, confidence: call?.confidence ?? 1 });
}

export function parseAction(message) {
  const content = message?.content;
  const calls = message?.tool_calls ?? [];
  if (calls.length > 1) return { ok: false, reason: 'many_actions' };
  if (calls.length === 1) {
    const parsed = fromToolCall(calls[0]);
    if (!parsed) return { ok: false, reason: 'bad_action' };
    if (!(content == null || (typeof content === 'string' && !content.trim()))) return { ok: false, reason: 'prose_with_action' };
    return { ok: true, action: parsed };
  }
  if (content == null || (typeof content === 'string' && !content.trim())) return { ok: false, reason: 'empty' };
  if (typeof content !== 'string') return { ok: false, reason: 'unparsed' };
  const trimmed = content.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = fromObject(JSON.parse(trimmed));
      if (!parsed) return { ok: false, reason: 'bad_action' };
      return { ok: true, action: parsed };
    } catch {
      return { ok: false, reason: 'unparsed' };
    }
  }
  return { ok: false, reason: 'unparsed' };
}

export function parseCompletion(response) {
  const message = response?.choices?.[0]?.message ?? response ?? {};
  return parseAction(message);
}
