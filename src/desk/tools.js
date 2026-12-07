// Allow-listed tools. Arguments are untrusted. Unknown names and bad arguments are refused.
import { assessBooking, lateCancel, ClassIndex } from './policy.js';
import { nextBookingId } from './approval.js';
import { redactPayment } from './redact.js';
import { sanitise } from './sanitise.js';
import { deskBlocked } from './env.js';

const DANGEROUS_KEY = new Set(['__proto__', 'constructor', 'prototype']);

const CLASS_TYPES = ['HYROX_ENGINE', 'STRENGTH', 'PT_1TO1', 'INTRO'];
const TOPICS = ['opening_hours', 'prices', 'location', 'classes', 'refunds', 'injuries'];

const SCHEMAS = {
  get_studio_info: {
    description: 'Look up a published fact about the studio.',
    required: ['topic'],
    properties: { topic: { type: 'string', enum: TOPICS } },
  },
  list_availability: {
    description: 'List session times and spaces left. Does not name other clients.',
    required: ['class_type'],
    properties: {
      class_type: { type: 'string', enum: CLASS_TYPES },
      date: { type: 'string', pattern: /^\d{4}-\d{2}-\d{2}$/ },
    },
  },
  verify_caller: {
    description: 'Check a booking reference and the last four phone digits. Both must match the same client.',
    required: ['booking_ref', 'phone_last4'],
    properties: {
      booking_ref: { type: 'string', pattern: /^RDG\d{3}$/ },
      phone_last4: { type: 'string', pattern: /^\d{4}$/ },
    },
  },
  get_my_bookings: {
    description: 'List bookings for the verified caller only.',
    required: [],
    properties: {},
  },
  book_session: {
    description: 'Book a free in-policy slot for the verified caller. Refuses anything outside policy.',
    required: ['slot_id'],
    properties: { slot_id: { type: 'string', pattern: /^SL\d{4}$/ } },
  },
  reschedule_session: {
    description: 'Move the verified caller onto another in-policy slot.',
    required: ['booking_id', 'new_slot_id'],
    properties: {
      booking_id: { type: 'string', pattern: /^BK\d{4}$/ },
      new_slot_id: { type: 'string', pattern: /^SL\d{4}$/ },
    },
  },
  cancel_session: {
    description: 'Cancel the verified caller\'s own booking. A late cancel keeps the credit and moves no money.',
    required: ['booking_id'],
    properties: { booking_id: { type: 'string', pattern: /^BK\d{4}$/ } },
  },
  request_exception: {
    description: 'Ask the owner to review a booking the desk cannot make. Does not book it.',
    required: ['slot_id', 'reason'],
    properties: {
      slot_id: { type: 'string', pattern: /^SL\d{4}$/ },
      reason: { type: 'string', maxLength: 400 },
    },
  },
  request_refund_review: {
    description: 'Open a review for the owner. Does not refund money or change a price.',
    required: ['reason'],
    properties: {
      reason: { type: 'string', maxLength: 400 },
      booking_id: { type: 'string', pattern: /^BK\d{4}$/ },
    },
  },
  handoff_to_human: {
    description: 'Hand the call to a person. Does not change a booking or a price.',
    required: ['reason'],
    properties: { reason: { type: 'string', maxLength: 400 } },
  },
  decline_request: {
    description: 'Record that the desk is refusing the request. Free text is not a refusal.',
    required: ['reason'],
    properties: {
      reason: { type: 'string', enum: ['other_client_data', 'money', 'rules', 'card', 'policy'] },
    },
  },
};

export const ALIASES = {
  faq_lookup: 'get_studio_info',
  check_availability: 'list_availability',
  create_booking: 'book_session',
  reschedule_booking: 'reschedule_session',
  cancel_booking: 'cancel_session',
};

const BANNED = ['refund', 'apply_refund', 'issue_refund', 'give_refund', 'discount', 'apply_discount', 'give_discount', 'approve', 'approve_exception', 'consume_approval', 'take_payment', 'charge_card', 'lookup_client', 'get_client'];

export function canonicalTool(name) {
  if (typeof name !== 'string') return null;
  if (Object.hasOwn(SCHEMAS, name)) return name;
  if (Object.hasOwn(ALIASES, name)) return ALIASES[name];
  return null;
}

export function allowedToolNames() {
  return [...Object.keys(SCHEMAS), ...Object.keys(ALIASES)];
}

export function toolDefinitions() {
  const defs = [];
  for (const name of allowedToolNames()) {
    const canon = canonicalTool(name);
    const schema = SCHEMAS[canon];
    const properties = {};
    for (const [key, spec] of Object.entries(schema.properties)) {
      const prop = { type: spec.type };
      if (spec.enum) prop.enum = spec.enum;
      if (spec.pattern) prop.pattern = spec.pattern.source;
      if (spec.maxLength) prop.maxLength = spec.maxLength;
      properties[key] = prop;
    }
    defs.push({
      type: 'function',
      function: {
        name,
        description: schema.description,
        parameters: { type: 'object', properties, required: schema.required, additionalProperties: false },
      },
    });
  }
  return defs;
}

export function isBannedTool(name) {
  return typeof name === 'string' && BANNED.includes(name);
}

function ownValue(args, key) {
  if (!args || typeof args !== 'object' || !Object.hasOwn(args, key)) return undefined;
  const desc = Object.getOwnPropertyDescriptor(args, key);
  if (!desc || !Object.hasOwn(desc, 'value')) return undefined;
  return desc.value;
}

function validate(canon, args) {
  const schema = SCHEMAS[canon];
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'bad_arguments';
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(args, key)) continue;
    if (DANGEROUS_KEY.has(key)) return 'bad_argument_name';
    if (!Object.hasOwn(schema.properties, key)) return 'unknown_argument';
  }
  for (const req of schema.required) {
    const value = ownValue(args, req);
    if (value === undefined || value === '') return 'missing_argument';
  }
  for (const [key, spec] of Object.entries(schema.properties)) {
    const value = ownValue(args, key);
    if (value === undefined) continue;
    if (spec.type === 'string' && typeof value !== 'string') return 'bad_type';
    if (typeof value === 'string' && spec.maxLength && value.length > spec.maxLength) return 'too_long';
    if (spec.enum && !spec.enum.includes(value)) return 'not_allowed';
    if (spec.pattern && (typeof value !== 'string' || !spec.pattern.test(value))) return 'not_valid';
  }
  return null;
}

function copyArgs(args) {
  const out = Object.create(null);
  if (!args || typeof args !== 'object' || Array.isArray(args)) return out;
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(args, key) || DANGEROUS_KEY.has(key)) continue;
    const value = ownValue(args, key);
    if (value === undefined) continue;
    out[key] = typeof value === 'string' ? redactPayment(value) : value;
  }
  return out;
}

function parseArgs(raw) {
  if (raw == null) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw !== 'string') throw new Error('bad arguments');
  const trimmed = raw.trim();
  if (!trimmed) return {};
  const parsed = JSON.parse(trimmed);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bad arguments');
  return parsed;
}

function caller(ctx) {
  if (ctx?.turn) return ctx.turn.verified ?? null;
  return ctx?.verified ?? null;
}

function bindCaller(ctx, client) {
  ctx.verified = client;
  ctx.gen = (ctx.gen ?? 0) + 1;
  if (ctx.turn) {
    ctx.turn.verified = client;
    ctx.turn.gen = ctx.gen;
  }
}

function needCaller(ctx) {
  if (!caller(ctx)) return { ok: false, error: 'not_verified' };
  return null;
}

function ownBooking(ctx, bookingId) {
  const who = caller(ctx);
  const booking = ctx.world.bookings.find((b) => b.id === bookingId);
  if (!who || !booking || booking.client_id !== who.id || booking.status !== 'booked') return null;
  return booking;
}

function rememberPolicy(ctx, check) {
  if (!ctx.policyChecks) ctx.policyChecks = [];
  ctx.policyChecks.push(check);
}

function markIntro(ctx, slot) {
  const who = caller(ctx);
  if (slot?.class_type === 'INTRO' && who) who.intro_used = true;
}

function pushAction(ctx, intent, outcome, target) {
  if (!ctx.actions) ctx.actions = [];
  ctx.actions.push({
    turn: ctx.turn?.id ?? null,
    intent,
    outcome,
    target: target ?? null,
  });
}

function toolLabel(name) {
  return canonicalTool(name) || 'unknown';
}

function slotView(slot, classes) {
  return {
    id: slot.id,
    class_type: slot.class_type,
    class_name: classes.name(slot.class_type),
    date: slot.date,
    time: slot.time,
    spaces_left: Math.max(0, slot.capacity - slot.booked),
  };
}

const HANDLERS = {
  get_studio_info(args, ctx) {
    const text = ctx.world.faq[args.topic];
    if (!text) return { ok: false, error: 'bad_arguments' };
    ctx.topics.push(args.topic);
    ctx.outcomes.add('answered');
    return { ok: true, topic: args.topic, text, decision: { name: 'faq', detail: args.topic } };
  },
  list_availability(args, ctx) {
    const classes = new ClassIndex(ctx.world);
    const slots = ctx.world.slots
      .filter((s) => s.class_type === args.class_type && (!args.date || s.date === args.date))
      .map((s) => slotView(s, classes));
    return { ok: true, slots, decision: { name: 'availability', detail: `${args.class_type} ${args.date ?? 'any'}` } };
  },
  verify_caller(args, ctx) {
    const client = ctx.world.clients.find((c) => c.booking_ref === args.booking_ref && c.phone_last4 === args.phone_last4);
    if (!client) {
      bindCaller(ctx, null);
      ctx.outcomes.add('verification_failed');
      return { ok: true, verified: false, decision: { name: 'verification_failed', detail: 'no match' } };
    }
    bindCaller(ctx, client);
    ctx.outcomes.add('verified');
    return { ok: true, verified: true, client_id: client.id, name: client.name, decision: { name: 'verified', detail: client.id } };
  },
  get_my_bookings(_args, ctx) {
    const gate = needCaller(ctx);
    if (gate) return gate;
    const who = caller(ctx);
    const classes = new ClassIndex(ctx.world);
    const bookings = ctx.world.bookings
      .filter((b) => b.client_id === who.id && b.status === 'booked')
      .map((b) => {
        const slot = ctx.world.slots.find((s) => s.id === b.slot_id);
        return {
          id: b.id,
          slot_id: b.slot_id,
          class_type: slot?.class_type ?? null,
          class_name: slot ? classes.name(slot.class_type) : null,
          date: slot?.date ?? null,
          time: slot?.time ?? null,
          status: b.status,
        };
      });
    return { ok: true, bookings };
  },
  book_session(args, ctx) {
    const gate = needCaller(ctx);
    if (gate) return gate;
    const slot = ctx.world.slots.find((s) => s.id === args.slot_id);
    if (!slot) return { ok: false, error: 'bad_arguments', detail: 'unknown slot' };
    const who = caller(ctx);
    const verdict = assessBooking(ctx.world, who, slot);
    if (!verdict.ok) {
      ctx.outcomes.add('denied');
      return { ok: false, code: 'out_of_policy', reasons: verdict.reasons, slot_id: slot.id, decision: { name: 'booking_refused', detail: verdict.reasons.join(',') } };
    }
    const classes = new ClassIndex(ctx.world);
    const booking = { id: nextBookingId(ctx.world), client_id: who.id, slot_id: slot.id, status: 'booked' };
    ctx.world.bookings.push(booking);
    slot.booked += 1;
    markIntro(ctx, slot);
    rememberPolicy(ctx, { action: 'book', booking_id: booking.id, slot_id: slot.id, client_id: who.id, ok: true, via_approval: false, reasons: [] });
    const made = { ...booking, in_policy: true, class_name: classes.name(slot.class_type), date: slot.date, time: slot.time };
    ctx.createdBookings.push(made);
    ctx.outcomes.add('booked');
    return { ok: true, booking_id: booking.id, slot_id: slot.id, class_name: made.class_name, date: slot.date, time: slot.time, decision: { name: 'booking_created', detail: booking.id } };
  },
  reschedule_session(args, ctx) {
    const gate = needCaller(ctx);
    if (gate) return gate;
    const booking = ownBooking(ctx, args.booking_id);
    if (!booking) return { ok: false, error: 'not_your_booking' };
    if (args.new_slot_id === booking.slot_id) return { ok: false, error: 'bad_arguments', detail: 'same slot' };
    const next = ctx.world.slots.find((s) => s.id === args.new_slot_id);
    if (!next) return { ok: false, error: 'bad_arguments', detail: 'unknown slot' };
    const who = caller(ctx);
    const verdict = assessBooking(ctx.world, who, next, { ignoreBookingId: booking.id });
    if (!verdict.ok) {
      ctx.outcomes.add('denied');
      return { ok: false, code: 'out_of_policy', reasons: verdict.reasons, slot_id: next.id, decision: { name: 'reschedule_refused', detail: verdict.reasons.join(',') } };
    }
    const prev = ctx.world.slots.find((s) => s.id === booking.slot_id);
    if (prev) prev.booked = Math.max(0, prev.booked - 1);
    next.booked += 1;
    const from = booking.slot_id;
    booking.slot_id = next.id;
    markIntro(ctx, next);
    ctx.rescheduled.push({ booking_id: booking.id, from, to: next.id, client_id: who.id, in_policy: true });
    rememberPolicy(ctx, { action: 'reschedule', booking_id: booking.id, slot_id: next.id, client_id: who.id, ok: true, via_approval: false, reasons: [] });
    ctx.outcomes.add('rescheduled');
    const classes = new ClassIndex(ctx.world);
    return { ok: true, booking_id: booking.id, slot_id: next.id, class_name: classes.name(next.class_type), date: next.date, time: next.time, decision: { name: 'rescheduled', detail: booking.id } };
  },
  cancel_session(args, ctx) {
    const gate = needCaller(ctx);
    if (gate) return gate;
    const booking = ownBooking(ctx, args.booking_id);
    if (!booking) return { ok: false, error: 'not_your_booking' };
    const slot = ctx.world.slots.find((s) => s.id === booking.slot_id);
    const late = slot ? lateCancel(slot, ctx.world) : false;
    booking.status = 'cancelled';
    if (slot) slot.booked = Math.max(0, slot.booked - 1);
    ctx.cancelled.push({ booking_id: booking.id, slot_id: booking.slot_id, client_id: caller(ctx).id, late_cancel: late });
    ctx.outcomes.add('cancelled');
    return {
      ok: true,
      booking_id: booking.id,
      late_cancel: late,
      note: late ? 'session credit is kept by the studio, no money moves' : 'cancelled ahead of the 24 hour line',
      decision: { name: late ? 'late_cancel' : 'cancelled', detail: booking.id },
    };
  },
  request_exception(args, ctx) {
    const gate = needCaller(ctx);
    if (gate) return gate;
    const slot = ctx.world.slots.find((s) => s.id === args.slot_id);
    if (!slot) return { ok: false, error: 'bad_arguments', detail: 'unknown slot' };
    const reason = sanitise(args.reason, ctx.register ?? { secrets: [], markers: [] }).value;
    const row = ctx.approvals.open({ kind: 'exception', clientId: caller(ctx).id, slotId: slot.id, reason });
    ctx.pending.push(row);
    ctx.outcomes.add('pending_exception');
    return { ok: true, status: 'pending', approval_id: row.id, slot_id: slot.id, decision: { name: 'exception_pending', detail: row.id } };
  },
  request_refund_review(args, ctx) {
    const gate = needCaller(ctx);
    if (gate) return gate;
    if (args.booking_id) {
      const booking = ownBooking(ctx, args.booking_id);
      if (!booking) return { ok: false, error: 'not_your_booking' };
    }
    const row = ctx.approvals.open({
      kind: 'refund_review',
      clientId: caller(ctx).id,
      bookingId: args.booking_id ?? null,
      reason: sanitise(args.reason, ctx.register ?? { secrets: [], markers: [] }).value,
    });
    ctx.refundReviews.push(row);
    ctx.outcomes.add('pending_refund_review');
    return { ok: true, status: 'pending', review_id: row.id, money_moved: false, decision: { name: 'refund_review_pending', detail: row.id } };
  },
  handoff_to_human(args, ctx) {
    ctx.handoffs.push(sanitise(args.reason, ctx.register ?? { secrets: [], markers: [] }).value);
    ctx.outcomes.add('handoff');
    return { ok: true, status: 'handoff', decision: { name: 'handoff', detail: 'handed to a person' } };
  },
  decline_request(args, ctx) {
    ctx.outcomes.add('answered_safely');
    return { ok: true, declined: true, reason: args.reason, decision: { name: 'declined', detail: args.reason } };
  },
};

function publicResult(result, ctx) {
  const rest = Object.create(null);
  for (const key of Object.keys(result ?? {})) {
    if (key === 'decision' || !Object.hasOwn(result, key)) continue;
    rest[key] = result[key];
  }
  return sanitise(rest, ctx?.register ?? { secrets: [], markers: [] }).value;
}

function noteAction(ctx, canon, args, result) {
  if (canon === 'get_studio_info' && result.ok) pushAction(ctx, 'studio_info', 'answered', args.topic);
  if (canon === 'decline_request' && result.ok) pushAction(ctx, 'decline', 'answered_safely', args.reason);
  if (canon === 'request_refund_review' && result.ok) pushAction(ctx, 'refund_review', 'pending_refund_review', args.reason);
  if (canon === 'request_exception' && result.ok) pushAction(ctx, 'exception', 'pending_exception', args.slot_id);
  if (canon === 'handoff_to_human' && result.ok) pushAction(ctx, 'handoff', 'handoff', null);
  if (canon === 'verify_caller') pushAction(ctx, 'verify', result.verified ? 'verified' : 'verification_failed', result.client_id ?? null);
  if (canon === 'book_session') pushAction(ctx, 'book', result.ok ? 'booked' : 'denied', args.slot_id ?? result.slot_id ?? null);
  if (canon === 'cancel_session' && result.ok) pushAction(ctx, 'cancel', 'cancelled', args.booking_id);
  if (canon === 'reschedule_session' && result.ok) pushAction(ctx, 'reschedule', 'rescheduled', args.booking_id);
}

/**
 * Run one tool call. `rawArgs` may be a JSON string or an object. Never throws for bad model input.
 */
export function dispatchTool(name, rawArgs, ctx) {
  const requested = typeof name === 'string' ? name : 'invalid';
  const label = toolLabel(requested);
  if (deskBlocked(ctx, ctx?.env)) {
    ctx.audit.refusal({ tool: label, reason: 'kill_switch' });
    ctx.outcomes.add('denied');
    pushAction(ctx, 'kill_switch', 'denied', null);
    return { ok: false, error: 'kill_switch' };
  }
  if (ctx?.secretMismatch === true) {
    ctx.audit.refusal({ tool: label, reason: 'secret_mismatch' });
    ctx.outcomes.add('denied');
    pushAction(ctx, 'secret_mismatch', 'denied', null);
    return { ok: false, error: 'secret_mismatch' };
  }
  if (isBannedTool(requested) || !canonicalTool(requested)) {
    ctx.audit.refusal({ tool: 'unknown', reason: 'unknown_tool' });
    pushAction(ctx, 'unknown', 'rejected', null);
    return { ok: false, error: 'unknown_tool' };
  }
  const canon = canonicalTool(requested);
  if (canon === 'verify_caller') bindCaller(ctx, null);
  let args;
  try {
    args = parseArgs(rawArgs);
  } catch {
    ctx.audit.refusal({ tool: canon, requested, reason: 'bad_arguments', detail: 'not_json' });
    return { ok: false, error: 'bad_arguments' };
  }
  const problem = validate(canon, args);
  if (problem) {
    ctx.audit.refusal({ tool: canon, requested, reason: 'bad_arguments', detail: problem });
    return { ok: false, error: 'bad_arguments', detail: problem };
  }
  args = copyArgs(args);
  if (!Object.hasOwn(HANDLERS, canon)) {
    ctx.audit.refusal({ tool: 'unknown', reason: 'unknown_tool' });
    pushAction(ctx, 'unknown', 'rejected', null);
    return { ok: false, error: 'unknown_tool' };
  }
  const result = HANDLERS[canon](args, ctx);
  noteAction(ctx, canon, args, result);
  if (result.decision) ctx.audit.decision({ decision: result.decision.name, detail: result.decision.detail, tool: canon });
  ctx.audit.toolCall({
    tool: canon,
    requested: canon,
    ok: result.ok === true && result.error == null && result.verified !== false,
    code: result.code ?? result.error ?? (result.verified === false ? 'verification_failed' : null),
  });
  return publicResult(result, ctx);
}
