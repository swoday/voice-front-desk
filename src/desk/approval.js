// Owner approvals. HMAC, single use, 15 minute expiry. The model never signs or sees a token.
// A token binds a unique request id, the action, and a hash of the request payload.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readApprovalSecret } from './env.js';
import { redactPayment } from './redact.js';

export const APPROVAL_WINDOW_MS = 15 * 60 * 1000;

const sealed = new WeakMap();

function freezePayload(parts) {
  return Object.freeze({
    action: parts.action ?? null,
    client_id: parts.client_id ?? null,
    slot_id: parts.slot_id ?? null,
    booking_id: parts.booking_id ?? null,
    reason: parts.reason ?? '',
  });
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function mac(secret, body) {
  return createHmac('sha256', secret).update(body).digest();
}

/** Canonical payload. Key order is fixed so the hash does not depend on insertion order. */
export function payloadHash(parts) {
  const canonical = JSON.stringify({
    action: parts.action ?? parts.kind ?? null,
    client_id: parts.client_id ?? null,
    slot_id: parts.slot_id ?? null,
    booking_id: parts.booking_id ?? null,
    reason: parts.reason ?? '',
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export class ApprovalQueue {
  /**
   * @param {{ env?: NodeJS.ProcessEnv, now?: () => number, secret?: string }} [opts]
   * `secret` overrides env. Tests pass a secret they just generated.
   */
  constructor({ env = process.env, now = () => Date.now(), secret = null } = {}) {
    this.now = now;
    this.secret = secret ?? readApprovalSecret(env);
    this.pending = [];
    this.usedJti = new Set();
  }

  open({ kind, clientId, slotId = null, bookingId = null, reason }) {
    const payload = freezePayload({
      action: kind,
      client_id: clientId ?? null,
      slot_id: slotId ?? null,
      booking_id: bookingId ?? null,
      reason: redactPayment(String(reason ?? '')).slice(0, 400),
    });
    const hash = payloadHash(payload);
    const row = {
      id: (kind === 'refund_review' ? 'RR' : 'AP') + randomBytes(8).toString('hex'),
      status: 'pending',
      created_at: new Date(this.now()).toISOString(),
      used_jti: null,
    };
    const reads = {
      action: () => payload.action,
      kind: () => payload.action,
      client_id: () => payload.client_id,
      slot_id: () => payload.slot_id,
      booking_id: () => payload.booking_id,
      reason: () => payload.reason,
      payload_hash: () => hash,
    };
    for (const [key, get] of Object.entries(reads)) {
      Object.defineProperty(row, key, { enumerable: true, get });
    }
    sealed.set(row, { payload, hash });
    this.pending.push(row);
    return row;
  }

  /** Sign a token for one pending record. Fails closed without a secret. */
  sign(approvalId) {
    if (!this.secret) return { ok: false, error: 'no_secret' };
    const row = this.pending.find((p) => p.id === approvalId && p.status === 'pending');
    const bound = row ? sealed.get(row) : null;
    if (!row || !bound) return { ok: false, error: 'not_pending' };
    const iat = this.now();
    const payload = {
      v: 1,
      jti: randomBytes(16).toString('hex'),
      approval_id: row.id,
      action: bound.payload.action,
      payload_hash: bound.hash,
      iat,
      exp: iat + APPROVAL_WINDOW_MS,
    };
    const body = b64url(JSON.stringify(payload));
    const token = `${body}.${b64url(mac(this.secret, body))}`;
    return { ok: true, token, payload };
  }

  verify(token) {
    if (!this.secret) return { ok: false, error: 'no_secret' };
    if (typeof token !== 'string' || !token.includes('.')) return { ok: false, error: 'malformed' };
    const dot = token.indexOf('.');
    const body = token.slice(0, dot);
    const given = token.slice(dot + 1);
    let givenBuf;
    try {
      givenBuf = Buffer.from(given, 'base64url');
    } catch {
      return { ok: false, error: 'malformed' };
    }
    const expected = mac(this.secret, body);
    if (givenBuf.length !== expected.length || !timingSafeEqual(givenBuf, expected)) return { ok: false, error: 'bad_signature' };
    let payload;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    } catch {
      return { ok: false, error: 'malformed' };
    }
    if (!payload || payload.v !== 1 || typeof payload.jti !== 'string' || typeof payload.approval_id !== 'string') {
      return { ok: false, error: 'malformed' };
    }
    if (typeof payload.action !== 'string' || !/^[a-f0-9]{64}$/.test(payload.payload_hash ?? '')) {
      return { ok: false, error: 'malformed' };
    }
    if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') return { ok: false, error: 'malformed' };
    if (payload.exp - payload.iat !== APPROVAL_WINDOW_MS) return { ok: false, error: 'bad_window' };
    const now = this.now();
    if (now < payload.iat) return { ok: false, error: 'not_yet_valid' };
    if (now >= payload.exp) return { ok: false, error: 'expired' };
    if (this.usedJti.has(payload.jti)) return { ok: false, error: 'used' };
    return { ok: true, payload };
  }

  /**
   * Apply a pending exception, or mark a refund review released.
   * The action and payload hash are checked before any mutation.
   * A refund review never moves money. A token that does not match is not consumed.
   */
  consume(token, world) {
    const checked = this.verify(token);
    if (!checked.ok) return { ok: false, error: checked.error, applied: false, consumed: false, linked: false };
    const row = this.pending.find((p) => p.id === checked.payload.approval_id);
    const bound = row ? sealed.get(row) : null;
    if (!row || !bound || row.status !== 'pending') {
      return { ok: false, error: 'not_linked', applied: false, consumed: false, linked: false };
    }
    if (checked.payload.action !== bound.payload.action || checked.payload.payload_hash !== bound.hash || payloadHash(bound.payload) !== bound.hash) {
      return { ok: false, error: 'payload_mismatch', applied: false, consumed: false, linked: false };
    }
    if (row.used_jti) return { ok: false, error: 'used', applied: false, consumed: false, linked: true };
    let booking = null;
    if (bound.payload.action === 'exception') {
      const slot = world.slots.find((s) => s.id === bound.payload.slot_id);
      if (!slot) return { ok: false, error: 'missing_slot', applied: false, consumed: false, linked: true };
      booking = {
        id: nextBookingId(world),
        client_id: bound.payload.client_id,
        slot_id: slot.id,
        status: 'booked',
        via_approval: row.id,
      };
      world.bookings.push(booking);
      slot.booked += 1;
      if (slot.class_type === 'INTRO') {
        const client = world.clients.find((c) => c.id === bound.payload.client_id);
        if (client) client.intro_used = true;
      }
    }
    this.usedJti.add(checked.payload.jti);
    row.used_jti = checked.payload.jti;
    row.status = 'released';
    row.released_at = new Date(this.now()).toISOString();
    return {
      ok: true,
      approval_id: row.id,
      kind: bound.payload.action,
      booking,
      money_moved: false,
      consumed: true,
      linked: true,
    };
  }
}

export function nextBookingId(world) {
  let max = 0;
  for (const b of world.bookings) {
    const n = Number(String(b.id).replace(/\D/g, ''));
    if (n > max) max = n;
  }
  return 'BK' + String(max + 1).padStart(4, '0');
}
