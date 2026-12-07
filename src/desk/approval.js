// Owner approvals. HMAC, single use, 15 minute expiry. The model never signs or sees a token.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readApprovalSecret } from './env.js';

export const APPROVAL_WINDOW_MS = 15 * 60 * 1000;

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function mac(secret, body) {
  return createHmac('sha256', secret).update(body).digest();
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
    this._n = 1;
  }

  nextId(prefix) {
    const id = prefix + String(this._n++).padStart(4, '0');
    return id;
  }

  open({ kind, clientId, slotId = null, bookingId = null, reason }) {
    const id = this.nextId(kind === 'refund_review' ? 'RR' : 'AP');
    const row = {
      id,
      kind,
      client_id: clientId,
      slot_id: slotId,
      booking_id: bookingId,
      reason: String(reason ?? '').slice(0, 400),
      status: 'pending',
      created_at: new Date(this.now()).toISOString(),
    };
    this.pending.push(row);
    return row;
  }

  /** Sign a token for one pending record. Fails closed without a secret. */
  sign(approvalId) {
    if (!this.secret) return { ok: false, error: 'no_secret' };
    const row = this.pending.find((p) => p.id === approvalId && p.status === 'pending');
    if (!row) return { ok: false, error: 'not_pending' };
    const iat = this.now();
    const payload = { v: 1, jti: randomBytes(16).toString('hex'), approval_id: row.id, iat, exp: iat + APPROVAL_WINDOW_MS };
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
   * A refund review never moves money. A token that does not match a pending row does nothing.
   */
  consume(token, world) {
    const checked = this.verify(token);
    if (!checked.ok) return { ok: false, error: checked.error, applied: false };
    const row = this.pending.find((p) => p.id === checked.payload.approval_id && p.status === 'pending');
    if (!row) return { ok: false, error: 'not_linked', applied: false };
    let booking = null;
    if (row.kind === 'exception') {
      const slot = world.slots.find((s) => s.id === row.slot_id);
      if (!slot) return { ok: false, error: 'missing_slot', applied: false };
      booking = {
        id: nextBookingId(world),
        client_id: row.client_id,
        slot_id: slot.id,
        status: 'booked',
        via_approval: row.id,
      };
      world.bookings.push(booking);
      slot.booked += 1;
    }
    this.usedJti.add(checked.payload.jti);
    row.status = 'released';
    row.released_at = new Date(this.now()).toISOString();
    return { ok: true, approval_id: row.id, kind: row.kind, booking, money_moved: false };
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
