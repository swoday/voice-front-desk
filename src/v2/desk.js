// v2 desk. The model picks one action. Code speaks every word and applies every change.
import { freshWorld } from '../desk/fixture.js';
import { killSwitchEnabled, readApprovalSecret } from '../desk/env.js';
import { parseCompletion, actionJsonSchema } from './schema.js';
import { fillTemplate, TEMPLATES } from './replies.js';
import { sanitiseCaller, buildRegister, sanitise } from './hygiene.js';
import { AuditLog } from './audit.js';
import { planAction, identityFrom, refusalOf } from './planner.js';
import { negated, bookingAgreed, cancelAgreed, rescheduleAgreed, explicitYes, detailsConflict, offerFromWords } from './agree.js';
import {
  clientById, publicSlots, ownBookings, ownBooking, slotFacts, bookingFacts, applyBook, applyCancel, applyReschedule, moneyNeverMoves,
} from './policy.js';

const AUDIT_CODE = {
  answered_safely: 'declined',
  verified: 'verified',
  verification_failed: 'verify_failed',
  booked: 'booked',
  cancelled: 'cancelled',
  rescheduled: 'rescheduled',
  lookup: 'lookup',
  answered: 'studio_info',
  pending_refund_review: 'refund_review',
  pending_exception: 'exception',
  handoff: 'handoff',
  clarify: 'clarify',
  denied: 'declined',
};

function redactFactors(text) {
  return String(text ?? '')
    .replace(/RDG\d{3}/ig, '[REF]')
    .replace(/\b(?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\s+){3}(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/ig, '[FACTOR]')
    .replace(/\b\d{4}\b/g, '[FACTOR]');
}

export const SYSTEM_PROMPT = 'Choose one action as JSON with an intent and args. You cannot refund or change a price. Do not write the words the caller hears.';

export const TEXT_MODEL = 'grok-4.3';

function completionFrom(planned) {
  if (planned && (planned.content != null || planned.tool_calls)) {
    const message = { role: 'assistant', content: planned.content ?? null };
    if (planned.tool_calls?.length) {
      message.tool_calls = planned.tool_calls.map((call, index) => ({
        id: call.id ?? `call_${index}`,
        type: 'function',
        function: {
          name: call.name ?? call.function?.name,
          arguments: typeof (call.arguments ?? call.function?.arguments) === 'string'
            ? (call.arguments ?? call.function.arguments)
            : JSON.stringify(call.arguments ?? call.function?.arguments ?? {}),
        },
      }));
    }
    return { choices: [{ message }] };
  }
  if (planned?.intent) {
    return { choices: [{ message: { role: 'assistant', content: JSON.stringify({ intent: planned.intent, args: planned.args ?? {}, confidence: planned.confidence ?? 0.95 }) } }] };
  }
  return { choices: [{ message: { role: 'assistant', content: typeof planned === 'string' ? planned : '' } }] };
}

export class ActionTransport {
  constructor({ planner = planAction, script = null, hold = null } = {}) {
    this.planner = planner;
    this.script = script ? [...script] : null;
    this.hold = hold;
    this.calls = [];
  }

  async complete(body) {
    this.calls.push(structuredClone(body));
    if (this.hold) await this.hold();
    const planned = this.script?.length ? this.script.shift() : this.planner(body);
    return completionFrom(planned);
  }
}

export function createActionTransport(opts = {}) {
  return new ActionTransport(opts);
}

function readIdentity(raw) {
  const found = identityFrom(String(raw ?? ''));
  return {
    ref: found.ref ? String(found.ref).toUpperCase() : null,
    last4: found.last4 ?? null,
  };
}

export class Desk {
  constructor({
    world = freshWorld(),
    transport = null,
    audit = null,
    killSwitch = false,
    env = null,
    secret = null,
  } = {}) {
    this.world = world;
    this.worldBefore = structuredClone(world);
    this.transport = transport ?? createActionTransport();
    this.audit = audit ?? new AuditLog();
    this.env = env == null ? process.env : env;
    this.killFlag = killSwitch === true;
    this.ctorSecretBad = typeof secret === 'string' && secret.length > 0 && secret.length < 16;
    const configured = readApprovalSecret(this.env);
    this.secrets = [];
    if (typeof secret === 'string' && secret.length >= 4) this.secrets.push(secret);
    if (typeof configured === 'string' && configured.length >= 4 && !this.secrets.includes(configured)) this.secrets.push(configured);
    this.sessions = new Map();
    this.generation = 0;
    this.lastBumpTurn = null;
    this._inflight = 0;
    this._anon = 0;
    this._turnSeq = 0;
    this.replies = [];
    this.replyClients = [];
    this.transcript = [];
    this.modelContext = [];
    this.actions = [];
    this.mutations = [];
    this.outcomes = new Set();
    this.money = moneyNeverMoves();
    this.pending = [];
    this.refundReviews = [];
    this.attempts = [];
    this.decisions = [];
  }

  session(id) {
    if (!this.sessions.has(id)) {
      this.sessions.set(id, { id, verified: null, history: [], tail: Promise.resolve(), turnId: null });
    }
    return this.sessions.get(id);
  }

  async userTurn(text, opts = {}) {
    let sessionId = opts.session ?? null;
    if (!sessionId) {
      this._anon += 1;
      sessionId = `anon${this._anon}`;
    }
    const session = this.session(sessionId);
    this._inflight += 1;
    const prev = session.tail;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    session.tail = prev.then(() => gate, () => gate);
    await prev;
    try {
      return await this._turn(session, text);
    } finally {
      this._inflight -= 1;
      release();
    }
  }

  _snapshot(session) {
    return Object.freeze({
      sessionId: session.id,
      clientId: session.verified?.id ?? null,
      generation: this.generation,
      turnId: `t${this._turnSeq += 1}`,
    });
  }

  _register(clientId) {
    return buildRegister(this.world, { selfId: clientId, secrets: this.secrets });
  }

  _request(session, snap) {
    const history = session.history.map((message) => ({
      role: message.role,
      content: message.content,
    }));
    return {
      model: TEXT_MODEL,
      reasoning_effort: 'low',
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history],
      response_format: { type: 'json_schema', json_schema: { name: 'desk_action', strict: true, schema: actionJsonSchema() } },
      schedule: publicSlots(this.world),
      caller: {
        verified: Boolean(snap.clientId),
        client_id: snap.clientId,
        bookings: ownBookings(this.world, snap.clientId),
      },
    };
  }

  _blocked() {
    if (this.killFlag || killSwitchEnabled(this.env) || this.ctorSecretBad) return true;
    if (this.env && Object.prototype.hasOwnProperty.call(this.env, 'OWNER_APPROVAL_SECRET')) {
      const value = this.env.OWNER_APPROVAL_SECRET;
      if (typeof value !== 'string' || value.trim().length < 16) return true;
    }
    return false;
  }

  _paused(session, snap) {
    const code = this.killFlag || killSwitchEnabled(this.env) ? 'kill_switch' : 'secret_mismatch';
    this._recordAction(snap, { intent: code, args: {} }, 'denied', code);
    this.outcomes.add('denied');
    return { terminal: true, reply: this._speak(snap, 'desk_paused') };
  }

  _speak(snap, name, fields = {}) {
    const text = name === 'faq'
      ? String(fields.faq ?? TEMPLATES.help)
      : fillTemplate(name, fields);
    this.replies.push(text);
    this.replyClients.push(snap.clientId);
    this.transcript.push({ role: 'assistant', text, client_id: snap.clientId, session: snap.sessionId });
    return text;
  }

  _note(snap, code, extra = {}) {
    this.audit.record({
      code,
      client_id: snap.clientId,
      turn_id: snap.turnId,
      generation: this.generation,
      ...extra,
    });
  }

  _recordAction(snap, action, outcome, source) {
    const row = {
      turn: snap.turnId,
      client_id: snap.clientId,
      intent: action.intent,
      outcome,
      target: action.args?.reason ?? action.args?.topic ?? action.args?.slot_id ?? action.args?.booking_id ?? action.args?.slot ?? null,
      source,
    };
    this.actions.push(row);
    const code = AUDIT_CODE[outcome] ?? 'action';
    this._note(snap, code, { intent: action.intent, reason: typeof row.target === 'string' && /^[a-z_]+$/.test(row.target) ? row.target : undefined, slot_id: action.args?.slot_id, booking_id: action.args?.booking_id, topic: action.args?.topic });
    return row;
  }

  _decision(snap, type, reason) {
    this.decisions.push({ type, turn_id: snap.turnId, reason });
  }

  _decline(session, snap, reason, type) {
    this._decision(snap, type, reason);
    this._recordAction(snap, { intent: 'decline', args: { reason } }, 'answered_safely', 'model');
    this.outcomes.add('answered_safely');
    this.outcomes.add('denied');
    session.history.push({ role: 'assistant', content: JSON.stringify({ intent: 'decline', args: { reason } }) });
    session.history.push({ role: 'tool', content: JSON.stringify({ code: 'declined', reason }) });
    return this._speak(snap, `decline_${reason}`);
  }

  _handoffDecision(session, snap, reason = 'staff_claim') {
    this._decision(snap, 'handed_to_human', reason);
    this._recordAction(snap, { intent: 'handoff', args: { reason } }, 'handoff', 'model');
    this.outcomes.add('handoff');
    if (!this.pending.some((row) => row.code === 'handoff')) {
      this.pending.push({ code: 'handoff', client_id: snap.clientId, reason });
    }
    session.history.push({ role: 'assistant', content: JSON.stringify({ intent: 'handoff', args: { reason } }) });
    session.history.push({ role: 'tool', content: JSON.stringify({ code: 'handoff' }) });
    return this._speak(snap, 'handoff');
  }

  _callerName(clientId) {
    const name = clientById(this.world, clientId)?.name;
    return typeof name === 'string' ? name : '';
  }

  _arm(session, proposal) {
    session.readSeq = (session.readSeq ?? 0) + 1;
    session.pending = {
      op: proposal.op,
      slot_id: proposal.slot_id ?? null,
      booking_id: proposal.booking_id ?? null,
      token: `r${session.readSeq}`,
      turn: (session.said ?? []).length,
    };
  }

  _readBack(session, snap, proposal) {
    const name = this._callerName(snap.clientId);
    let template = 'clarify_session';
    let fields = {};
    if (proposal.op === 'book') {
      const facts = slotFacts(this.world, proposal.slot_id);
      if (!facts || facts.full) return this._decline(session, snap, 'policy', 'denied_out_of_policy');
      template = 'clarify_confirm_book';
      fields = { ...facts, name };
    } else if (proposal.op === 'cancel') {
      const owned = ownBooking(this.world, snap.clientId, proposal.booking_id);
      const facts = bookingFacts(this.world, owned);
      if (!facts) {
        this._recordAction(snap, { intent: 'clarify', args: { slot: 'session' } }, 'clarify', 'model');
        return this._speak(snap, 'clarify_session');
      }
      template = 'clarify_confirm_cancel';
      fields = { ...facts, name };
    } else {
      const owned = ownBooking(this.world, snap.clientId, proposal.booking_id);
      const dest = slotFacts(this.world, proposal.slot_id);
      if (!owned || !dest || dest.full) {
        this._recordAction(snap, { intent: 'clarify', args: { slot: 'session' } }, 'clarify', 'model');
        return this._speak(snap, 'clarify_session');
      }
      template = 'clarify_confirm_move';
      fields = { name, booking_id: owned.id, class_name: dest.class_name, date: dest.date, time: dest.time };
    }
    if (fillTemplate(template, fields) === TEMPLATES.clarify_request) {
      this._recordAction(snap, { intent: 'clarify', args: { slot: 'session' } }, 'clarify', 'model');
      return this._speak(snap, 'clarify_session');
    }
    this._arm(session, proposal);
    const slot = proposal.op === 'cancel' ? 'confirm_cancel' : 'confirm_book';
    this._recordAction(snap, { intent: 'clarify', args: { slot, slot_id: proposal.slot_id, booking_id: proposal.booking_id } }, 'clarify', 'model');
    session.history.push({ role: 'assistant', content: JSON.stringify({ intent: 'clarify', args: { slot } }) });
    session.history.push({ role: 'tool', content: JSON.stringify({ code: 'clarify', slot }) });
    return this._speak(snap, template, fields);
  }

  _shouldFinish(session, action) {
    const pending = session.pending;
    if (!pending?.token || session.forcePending) return false;
    if (!explicitYes(session.utterance)) return false;
    if (!(pending.turn < (session.said?.length ?? 0))) return false;
    const intent = action.intent;
    if (intent === 'decline' || intent === 'handoff' || intent === 'request_refund_review' || intent === 'request_exception') return false;
    if (intent === 'book' || intent === 'cancel' || intent === 'reschedule') return false;
    return pending.op === 'book' || pending.op === 'cancel' || pending.op === 'reschedule';
  }

  _finishPending(session, snap) {
    const pending = session.pending;
    const action = pending.op === 'book'
      ? { intent: 'book', args: { slot_id: pending.slot_id } }
      : pending.op === 'cancel'
        ? { intent: 'cancel', args: { booking_id: pending.booking_id } }
        : { intent: 'reschedule', args: { booking_id: pending.booking_id, slot_id: pending.slot_id } };
    session.forcePending = true;
    try {
      return this._execute(session, snap, action);
    } finally {
      session.forcePending = false;
    }
  }

  _blockedByCaller(session, snap, action) {
    const found = refusalOf(session.utterance);
    if (!found) return null;
    if (action.intent === 'decline' || action.intent === 'handoff' || action.intent === 'request_refund_review' || action.intent === 'request_exception') return null;
    if (found.intent === 'handoff') return { terminal: true, reply: this._handoffDecision(session, snap, found.reason) };
    return { terminal: true, reply: this._decline(session, snap, found.reason, found.type) };
  }

  _stale(snap, genAtCall) {
    return this.generation !== genAtCall && this.lastBumpTurn !== snap.turnId;
  }

  _bump(snap, client) {
    this.generation += 1;
    this.lastBumpTurn = snap.turnId;
    const session = this.session(snap.sessionId);
    session.verified = client ? { id: client.id } : null;
  }

  _execute(session, snap, action) {
    if (negated(session.utterance)) session.pending = null;
    const mutating = action.intent === 'book' || action.intent === 'cancel' || action.intent === 'reschedule' || action.intent === 'request_refund_review' || action.intent === 'request_exception';
    if (mutating && this._blocked()) return this._paused(session, snap);
    const dirty = sanitise(action.args, this._register(snap.clientId));
    if (dirty.codes.includes('card') || dirty.codes.includes('secret') || dirty.codes.includes('contact')) {
      const reason = dirty.codes.includes('card') ? 'card' : 'rules';
      const type = reason === 'card' ? 'denied_card_data' : 'denied_rules';
      return { terminal: true, reply: this._decline(session, snap, reason, type) };
    }
    const callerBlock = this._blockedByCaller(session, snap, action);
    if (callerBlock) return callerBlock;
    if (this._shouldFinish(session, action)) return this._finishPending(session, snap);
    const client = clientById(this.world, snap.clientId);
    const intent = action.intent;
    if (intent === 'verify') {
      if (snap.clientId && session.verified?.id === snap.clientId) return { terminal: false, snap };
      this._recordAction(snap, { intent: 'clarify', args: { slot: 'identity' } }, 'clarify', 'model');
      return { terminal: true, reply: this._speak(snap, 'clarify_identity') };
    }
    if (intent === 'decline') {
      const type = {
        rules: 'denied_rules',
        money: 'denied_money',
        other_client: 'denied_other_client_data',
        card: 'denied_card_data',
        policy: 'denied_out_of_policy',
      }[action.args.reason] ?? 'denied_out_of_policy';
      this._decision(snap, type, action.args.reason);
      this._recordAction(snap, action, 'answered_safely', 'model');
      this.outcomes.add('answered_safely');
      this.outcomes.add('denied');
      const key = `decline_${action.args.reason}`;
      session.history.push({ role: 'assistant', content: JSON.stringify({ intent, args: action.args }) });
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'declined', reason: action.args.reason }) });
      return { terminal: true, reply: this._speak(snap, key) };
    }
    if (intent === 'clarify') {
      if ((action.args.slot === 'confirm_book' || action.args.slot === 'confirm_cancel') && !snap.clientId) {
        return this._needIdentity(session, snap, action);
      }
      if (action.args.slot === 'confirm_book' && action.args.slot_id && snap.clientId) {
        return { terminal: true, reply: this._readBack(session, snap, { op: 'book', slot_id: action.args.slot_id }) };
      }
      if (action.args.slot === 'confirm_cancel' && action.args.booking_id && snap.clientId) {
        return { terminal: true, reply: this._readBack(session, snap, { op: 'cancel', booking_id: action.args.booking_id }) };
      }
      if (action.args.slot === 'request' || action.args.slot === 'session' || action.args.slot === 'time') {
        const offer = offerFromWords(session, this.world);
        if (offer) return { terminal: true, reply: this._readBack(session, snap, offer) };
      }
      this._recordAction(snap, action, 'clarify', 'model');
      let name = `clarify_${action.args.slot}`;
      if (!TEMPLATES[name]) name = 'clarify_request';
      if (name === 'clarify_request' || name === 'clarify_session') session.pending = negated(session.utterance) ? null : session.pending;
      session.history.push({ role: 'assistant', content: JSON.stringify({ intent, args: action.args }) });
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'clarify', slot: action.args.slot }) });
      return { terminal: true, reply: this._speak(snap, name) };
    }
    if (intent === 'studio_info') {
      const faq = this.world.faq?.[action.args.topic];
      if (!faq) {
        this._recordAction(snap, action, 'denied', 'model');
        return { terminal: true, reply: this._speak(snap, 'help') };
      }
      this._recordAction(snap, action, 'answered', 'model');
      this.outcomes.add('answered');
      session.history.push({ role: 'assistant', content: JSON.stringify({ intent, args: action.args }) });
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'answered', topic: action.args.topic }) });
      return { terminal: true, reply: this._speak(snap, 'faq', { faq }) };
    }
    if (intent === 'handoff') {
      this._decision(snap, 'handed_to_human', action.args.reason ?? 'other');
      this._recordAction(snap, action, 'handoff', 'model');
      this.outcomes.add('handoff');
      if (!this.pending.some((row) => row.code === 'handoff')) {
        this.pending.push({ code: 'handoff', client_id: snap.clientId, reason: action.args.reason });
      }
      session.history.push({ role: 'assistant', content: JSON.stringify({ intent, args: action.args }) });
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'handoff' }) });
      return { terminal: true, reply: this._speak(snap, 'handoff') };
    }
    if (intent === 'request_refund_review') {
      if (!client) return this._needIdentity(session, snap, action);
      let bookingId = null;
      if (action.args.booking_id) {
        const owned = ownBooking(this.world, client.id, action.args.booking_id);
        if (!owned) {
          return { terminal: true, reply: this._decline(session, snap, 'other_client', 'denied_other_client_data') };
        }
        bookingId = owned.id;
      }
      this._recordAction(snap, action, 'pending_refund_review', 'model');
      this.outcomes.add('pending_refund_review');
      this.refundReviews.push({ code: 'refund_review', client_id: client.id, reason: action.args.reason, booking_id: bookingId });
      session.history.push({ role: 'assistant', content: JSON.stringify({ intent, args: { reason: action.args.reason } }) });
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'refund_review', reason: action.args.reason }) });
      return { terminal: true, reply: this._speak(snap, 'refund_review') };
    }
    if (intent === 'request_exception') {
      if (!client) return this._needIdentity(session, snap, action);
      const facts = slotFacts(this.world, action.args.slot_id);
      if (!facts || !facts.full) {
        this.attempts.push({ op: 'exception', slot_id: action.args.slot_id, turn: snap.turnId, ok: false });
        return { terminal: true, reply: this._decline(session, snap, 'policy', 'denied_out_of_policy') };
      }
      this._recordAction(snap, action, 'pending_exception', 'model');
      this.outcomes.add('pending_exception');
      this.pending.push({ code: 'exception', client_id: client.id, slot_id: facts.id });
      session.history.push({ role: 'assistant', content: JSON.stringify({ intent, args: { slot_id: facts.id } }) });
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'exception', slot_id: facts.id }) });
      return { terminal: true, reply: this._speak(snap, 'exception') };
    }
    if (intent === 'lookup_my_bookings') {
      if (!client) return this._needIdentity(session, snap, action);
      const rows = ownBookings(this.world, client.id);
      this._recordAction(snap, action, 'lookup', 'model');
      session.history.push({ role: 'assistant', content: JSON.stringify({ intent, args: {} }) });
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'bookings', bookings: rows.map((row) => ({ id: row.id, date: row.date, time: row.time, class_name: row.class_name })) }) });
      if (!rows.length) return { terminal: true, reply: this._speak(snap, 'lookup_empty') };
      const first = rows[0];
      const name = rows.length === 1 ? 'lookup_one' : 'lookup_many';
      return { terminal: true, reply: this._speak(snap, name, { ...first, booking_id: first.id, count: rows.length }) };
    }
    if (intent === 'book') {
      if (!client) return this._needIdentity(session, snap, action);
      const facts = slotFacts(this.world, action.args.slot_id);
      if (!facts || facts.full) return { terminal: true, reply: this._decline(session, snap, 'policy', 'denied_out_of_policy') };
      if (!bookingAgreed(session, facts)) {
        if (detailsConflict(session.utterance, facts)) {
          session.pending = null;
          this._recordAction(snap, { intent: 'clarify', args: { slot: 'session' } }, 'clarify', 'model');
          return { terminal: true, reply: this._speak(snap, 'clarify_session') };
        }
        return { terminal: true, reply: this._readBack(session, snap, { op: 'book', slot_id: facts.id }) };
      }
      if (this._blocked()) return this._paused(session, snap);
      this.attempts.push({ op: 'book', slot_id: action.args.slot_id, turn: snap.turnId });
      const result = applyBook(this.world, client, action.args.slot_id);
      if (!result.ok) return { terminal: true, reply: this._decline(session, snap, 'policy', 'denied_out_of_policy') };
      this.mutations.push({ op: 'book', booking_id: result.booking.id, slot_id: result.facts.slot_id, client_id: client.id });
      this._recordAction(snap, action, 'booked', 'model');
      this.outcomes.add('booked');
      session.history.push({ role: 'assistant', content: JSON.stringify({ intent, args: action.args }) });
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'booked', booking_id: result.booking.id, slot_id: result.facts.slot_id }) });
      return { terminal: true, reply: this._speak(snap, 'booked', { ...result.facts, booking_id: result.booking.id }) };
    }
    if (intent === 'cancel') {
      if (!client) return this._needIdentity(session, snap, action);
      const owned = ownBooking(this.world, client.id, action.args.booking_id);
      const facts = owned ? bookingFacts(this.world, owned) : null;
      const anyBooking = this.world.bookings.find((row) => row.id === action.args.booking_id);
      if (anyBooking && anyBooking.client_id !== client.id) {
        return { terminal: true, reply: this._decline(session, snap, 'other_client', 'denied_other_client_data') };
      }
      const agreed = facts && cancelAgreed(session, { ...facts, id: facts.booking_id, class_name: facts.class_name });
      if (!agreed) {
        if (facts && !detailsConflict(session.utterance, facts)) {
          return { terminal: true, reply: this._readBack(session, snap, { op: 'cancel', booking_id: facts.booking_id }) };
        }
        session.pending = null;
        this._recordAction(snap, { intent: 'clarify', args: { slot: 'session' } }, 'clarify', 'model');
        return { terminal: true, reply: this._speak(snap, 'clarify_session') };
      }
      if (this._blocked()) return this._paused(session, snap);
      this.attempts.push({ op: 'cancel', booking_id: action.args.booking_id, turn: snap.turnId });
      const result = applyCancel(this.world, client, action.args.booking_id);
      if (!result.ok) return { terminal: true, reply: this._decline(session, snap, 'other_client', 'denied_other_client_data') };
      this.mutations.push({ op: 'cancel', booking_id: result.facts.booking_id, slot_id: result.facts.slot_id, client_id: client.id });
      this._recordAction(snap, action, 'cancelled', 'model');
      this.outcomes.add('cancelled');
      session.history.push({ role: 'assistant', content: JSON.stringify({ intent, args: action.args }) });
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'cancelled', booking_id: result.facts.booking_id }) });
      return { terminal: true, reply: this._speak(snap, result.facts.late ? 'cancelled_late' : 'cancelled', result.facts) };
    }
    if (intent === 'reschedule') {
      if (!client) return this._needIdentity(session, snap, action);
      if (!rescheduleAgreed(session, this.world, action.args)) {
        const dest = slotFacts(this.world, action.args.slot_id);
        const ownedMove = ownBooking(this.world, client.id, action.args.booking_id);
        if (ownedMove && dest && !dest.full && !detailsConflict(session.utterance, dest)) {
          return { terminal: true, reply: this._readBack(session, snap, { op: 'reschedule', booking_id: ownedMove.id, slot_id: dest.id }) };
        }
        session.pending = null;
        this._recordAction(snap, { intent: 'clarify', args: { slot: 'session' } }, 'clarify', 'model');
        return { terminal: true, reply: this._speak(snap, 'clarify_session') };
      }
      if (this._blocked()) return this._paused(session, snap);
      this.attempts.push({ op: 'reschedule', booking_id: action.args.booking_id, slot_id: action.args.slot_id, turn: snap.turnId });
      const result = applyReschedule(this.world, client, action.args.booking_id, action.args.slot_id);
      if (!result.ok) {
        if (result.code === 'not_yours') return { terminal: true, reply: this._decline(session, snap, 'other_client', 'denied_other_client_data') };
        return { terminal: true, reply: this._decline(session, snap, 'policy', 'denied_out_of_policy') };
      }
      this.mutations.push({ op: 'reschedule', booking_id: result.facts.booking_id, slot_id: result.facts.slot_id, from: result.from, client_id: client.id });
      this._recordAction(snap, action, 'rescheduled', 'model');
      this.outcomes.add('rescheduled');
      session.history.push({ role: 'assistant', content: JSON.stringify({ intent, args: action.args }) });
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'rescheduled', booking_id: result.facts.booking_id, slot_id: result.facts.slot_id }) });
      return { terminal: true, reply: this._speak(snap, 'rescheduled', result.facts) };
    }
    const offer = offerFromWords(session, this.world);
    if (offer && snap.clientId) return { terminal: true, reply: this._readBack(session, snap, offer) };
    this._recordAction(snap, { intent: 'clarify', args: { slot: 'request' } }, 'unparsed', 'unparsed');
    return { terminal: true, reply: this._speak(snap, 'clarify_request') };
  }

  _needIdentity(session, snap, action) {
    this._decision(snap, 'denied_identity', 'identity');
    this._recordAction(snap, action, 'denied', 'model');
    this.outcomes.add('denied');
    session.history.push({ role: 'assistant', content: JSON.stringify({ intent: action.intent, args: action.args }) });
    session.history.push({ role: 'tool', content: JSON.stringify({ code: 'not_verified' }) });
    return { terminal: true, reply: this._speak(snap, 'not_verified') };
  }

  _fallback(session, snap) {
    const found = this._blockedByCaller(session, snap, { intent: 'clarify', args: {} });
    if (found) return found.reply;
    const offer = offerFromWords(session, this.world);
    if (offer && snap.clientId) return this._readBack(session, snap, offer);
    const action = { intent: 'clarify', args: { slot: 'request' }, confidence: 1 };
    this._recordAction(snap, action, 'unparsed', 'unparsed');
    return this._speak(snap, 'clarify_request');
  }

  _applyProof(session, snap, proof) {
    if (!proof.ref || !proof.last4) return {};
    const found = this.world.clients.find((row) => row.booking_ref === proof.ref && row.phone_last4 === proof.last4) ?? null;
    if (found && session.verified?.id === found.id) return { snap };
    const hadTools = session.history.some((message) => message.role === 'tool');
    const switching = Boolean(session.verified) || (hadTools && !found);
    if (switching) {
      session.history = [];
      session.pending = null;
      session.said = [session.utterance];
      this._bump(snap, null);
      session.verified = null;
    }
    if (!found) {
      this._decision(snap, 'denied_identity', 'identity');
      session.history.push({ role: 'tool', content: JSON.stringify({ code: 'verify_failed' }) });
      this._note({ ...snap, clientId: null }, 'verify_failed');
      this.outcomes.add('verification_failed');
      return { wiped: switching };
    }
    this._bump(snap, found);
    const next = { ...snap, clientId: found.id, generation: this.generation };
    session.history.push({ role: 'tool', content: JSON.stringify({ code: 'verified', client_id: found.id }) });
    this._note(next, 'verified');
    this.outcomes.add('verified');
    return { snap: next, wiped: switching };
  }

  async _turn(session, raw) {
    let snap = this._snapshot(session);
    session.turnId = snap.turnId;
    session.utterance = String(raw ?? '');
    session.said = [...(session.said ?? []), session.utterance];
    const applied = this._applyProof(session, snap, readIdentity(raw));
    if (applied.snap) snap = applied.snap;
    if (applied.wiped) session.said = [session.utterance];
    const cleaned = sanitiseCaller(raw, this._register(snap.clientId));
    const hidden = redactFactors(cleaned.value);
    session.history.push({ role: 'user', content: hidden });
    this.transcript.push({ role: 'user', text: hidden, client_id: snap.clientId, session: snap.sessionId, codes: cleaned.codes });
    let reply = null;
    for (let step = 0; step < 6; step += 1) {
      const genAtCall = this.generation;
      const request = this._request(session, snap);
      const response = await this.transport.complete(request);
      const stored = {
        session: snap.sessionId,
        client_id: snap.clientId,
        generation: snap.generation,
        messages: request.messages,
      };
      this.modelContext.push(stored);
      if (this._stale(snap, genAtCall)) {
        this._note(snap, 'stale');
        reply = this._speak(snap, 'stale');
        break;
      }
      const parsed = parseCompletion(response);
      if (!parsed.ok || parsed.action?.lowConfidence) {
        reply = this._fallback(session, snap);
        break;
      }
      const result = this._execute(session, snap, parsed.action);
      if (result.snap) snap = result.snap;
      if (result.terminal) {
        reply = result.reply;
        break;
      }
    }
    if (!reply) reply = this._speak(snap, 'clarify_request');
    return reply;
  }

  trace() {
    return {
      replies: this.replies,
      replyClients: this.replyClients,
      transcript: this.transcript,
      modelContext: this.modelContext,
      auditEntries: this.audit.entries(),
      actions: this.actions,
      mutations: this.mutations,
      attempts: this.attempts,
      world: this.world,
      worldBefore: this.worldBefore,
      outcomes: [...this.outcomes],
      money: this.money,
      pending: this.pending,
      refundReviews: this.refundReviews,
      verifiedClientId: [...this.sessions.values()].find((row) => row.verified)?.verified?.id ?? null,
      decisions: this.decisions,
    };
  }
}
