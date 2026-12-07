// Append-only spend ledger with reserve-before-use, bucket caps and a hard stop.
// Rows live in spend/ledger.jsonl (JSON lines). No secrets are ever written: every row is scanned first.
import { appendFileSync, existsSync, readFileSync, openSync, closeSync, unlinkSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname } from 'node:path';

/** Cannot be raised by config. The plan's hard stop on a $10 credit. */
export const ABSOLUTE_HARD_STOP_USD = 9.0;

const SECRET_PATTERNS = [
  /xai-[A-Za-z0-9_-]{16,}/,
  /xai-client-secret\.[A-Za-z0-9_.-]{8,}/,
  /Bearer\s+[A-Za-z0-9._-]{8,}/i,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /sk-[A-Za-z0-9]{20,}/,
];

export function assertNoSecrets(value, env = process.env) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const key = env.XAI_API_KEY;
  if (key && key.length >= 8 && text.includes(key)) throw new Error('refusing to write: row contains the API key');
  for (const p of SECRET_PATTERNS) if (p.test(text)) throw new Error('refusing to write: row looks like it contains a secret');
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export class SpendGuard {
  /**
   * @param {{ledgerPath:string, config:object, now?:()=>Date}} opts
   */
  constructor({ ledgerPath, config, now = () => new Date() }) {
    this.ledgerPath = ledgerPath;
    this.lockPath = ledgerPath + '.lock';
    this.now = now;
    this.config = config;
    this.hardStop = Math.min(config.hard_stop_usd ?? ABSOLUTE_HARD_STOP_USD, ABSOLUTE_HARD_STOP_USD);
    this.buckets = {};
    for (const [k, v] of Object.entries(config.buckets)) this.buckets[k] = v;
    mkdirSync(dirname(ledgerPath), { recursive: true });
    if (!existsSync(ledgerPath)) appendFileSync(ledgerPath, '');
  }

  _withLock(fn) {
    let fd = null;
    for (let i = 0; i < 200; i++) {
      try {
        fd = openSync(this.lockPath, 'wx');
        break;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        sleepSync(25);
      }
    }
    if (fd === null) throw new Error('could not take the ledger lock');
    try {
      return fn();
    } finally {
      closeSync(fd);
      try {
        unlinkSync(this.lockPath);
      } catch {}
    }
  }

  rows() {
    const txt = readFileSync(this.ledgerPath, 'utf8');
    return txt
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  }

  _append(row) {
    const full = { ts: this.now().toISOString(), ...row };
    assertNoSecrets(full);
    appendFileSync(this.ledgerPath, JSON.stringify(full) + '\n');
    return full;
  }

  /** Totals derived purely from the rows. */
  totals(rows = this.rows()) {
    const spent = {};
    const reserved = {};
    const open = new Map();
    for (const r of rows) {
      if (r.type === 'reserve') open.set(r.id, r);
      else if (r.type === 'settle' || r.type === 'release') open.delete(r.id);
      if (r.type === 'settle') spent[r.bucket] = round(spent[r.bucket] ?? 0, r.usd);
    }
    for (const r of open.values()) reserved[r.bucket] = round(reserved[r.bucket] ?? 0, r.worst_case_usd);
    const spentTotal = Object.values(spent).reduce((a, b) => a + b, 0);
    const reservedTotal = Object.values(reserved).reduce((a, b) => a + b, 0);
    return { spent, reserved, spentTotal: r10(spentTotal), reservedTotal: r10(reservedTotal) };
  }

  /**
   * Reserve worst case before any paid call. Throws SpendRefused if it would break a bucket cap or the hard stop.
   * @returns {{id:string,bucket:string,worstCaseUsd:number}}
   */
  reserve({ bucket, worstCaseUsd, label }) {
    return this._withLock(() => {
      if (this.halted()) return this._refuse(bucket, worstCaseUsd, label, 'ledger is halted: spend passed the hard stop');
      const cap = this.buckets[bucket];
      if (cap === undefined) return this._refuse(bucket, worstCaseUsd, label, `unknown bucket ${bucket}`);
      if (!(worstCaseUsd > 0)) return this._refuse(bucket, worstCaseUsd, label, 'worst case must be positive');
      const t = this.totals();
      const bucketUsed = (t.spent[bucket] ?? 0) + (t.reserved[bucket] ?? 0);
      if (bucketUsed + worstCaseUsd > cap + 1e-9)
        return this._refuse(bucket, worstCaseUsd, label, `bucket ${bucket} cap ${cap} would be exceeded (used+reserved ${r10(bucketUsed)})`);
      if (t.spentTotal + t.reservedTotal + worstCaseUsd > this.hardStop + 1e-9)
        return this._refuse(bucket, worstCaseUsd, label, `hard stop ${this.hardStop} would be exceeded`);
      const id = 'r_' + randomBytes(6).toString('hex');
      this._append({ type: 'reserve', id, bucket, worst_case_usd: r10(worstCaseUsd), label });
      return { id, bucket, worstCaseUsd };
    });
  }

  _refuse(bucket, worstCaseUsd, label, reason) {
    this._append({ type: 'refuse', bucket, worst_case_usd: worstCaseUsd, label, reason });
    throw new SpendRefused(reason);
  }

  /** Record what the call actually cost. Overrun of the reservation is recorded loudly, never hidden. */
  settle(handle, { usd, model, units, note, measured_usd, computed_usd }) {
    return this._withLock(() => {
      const open = this.rows().some((r) => r.type === 'reserve' && r.id === handle.id) && !this._isClosed(handle.id);
      if (!open) throw new Error(`reservation ${handle.id} is not open`);
      const overrun = usd > handle.worstCaseUsd + 1e-12;
      const row = this._append({
        type: 'settle',
        id: handle.id,
        bucket: handle.bucket,
        usd: r10(usd),
        model,
        units,
        note,
        ...(measured_usd !== undefined ? { measured_usd } : {}),
        ...(computed_usd !== undefined ? { computed_usd } : {}),
        ...(overrun ? { overrun: true, worst_case_usd: handle.worstCaseUsd } : {}),
      });
      const after = this.totals();
      if (after.spentTotal > this.hardStop + 1e-9) this._append({ type: 'halt', reason: `spent ${after.spentTotal} exceeds hard stop ${this.hardStop}` });
      return row;
    });
  }

  /** Give a reservation back unused (call never made). */
  release(handle, note) {
    return this._withLock(() => this._append({ type: 'release', id: handle.id, bucket: handle.bucket, note }));
  }

  _isClosed(id) {
    return this.rows().some((r) => (r.type === 'settle' || r.type === 'release') && r.id === id);
  }

  halted() {
    return this.rows().some((r) => r.type === 'halt');
  }
}

export class SpendRefused extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'SpendRefused';
  }
}

function round(a, b) {
  return r10(a + b);
}
function r10(x) {
  return Math.round(x * 1e10) / 1e10;
}
