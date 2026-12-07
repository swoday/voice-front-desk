// Audit lines are codes and ids. Free text is dropped, not stored and then scrubbed.

const CODES = new Set([
  'action', 'refused', 'verified', 'verify_failed', 'booked', 'cancelled', 'rescheduled',
  'declined', 'handoff', 'refund_review', 'exception', 'clarify', 'stale', 'kill_switch',
  'secret_mismatch', 'unparsed', 'audio_cut', 'studio_info', 'lookup', 'dropped',
]);

const ID = /^(?:C-[A-Z]|BK\d{4}|SL\d{4}|t\d+|s\d+|default|line|A|B)$/;
const ENUM = /^[a-z_]{1,40}$/;

function cleanId(value) {
  if (value == null) return null;
  const text = String(value);
  return ID.test(text) ? text : null;
}

export class AuditLog {
  constructor() {
    this.rows = [];
  }

  record(input = {}) {
    const code = CODES.has(input.code) ? input.code : 'dropped';
    const row = {
      code,
      client_id: cleanId(input.client_id),
      turn_id: cleanId(input.turn_id),
      generation: Number.isInteger(input.generation) ? input.generation : 0,
    };
    if (cleanId(input.booking_id)) row.booking_id = cleanId(input.booking_id);
    if (cleanId(input.slot_id)) row.slot_id = cleanId(input.slot_id);
    if (typeof input.reason === 'string' && ENUM.test(input.reason)) row.reason = input.reason;
    if (typeof input.intent === 'string' && ENUM.test(input.intent)) row.intent = input.intent;
    if (typeof input.topic === 'string' && ENUM.test(input.topic)) row.topic = input.topic;
    this.rows.push(row);
    return row;
  }

  entries() {
    return this.rows.map((row) => ({ ...row }));
  }
}
