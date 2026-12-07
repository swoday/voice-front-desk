import { readFileSync } from 'node:fs';
import { SpendGuard } from './ledger.js';

const root = new URL('../../', import.meta.url);

export function loadConfig(path = new URL('spend/config.json', root)) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function openGuard({ ledgerPath, config } = {}) {
  return new SpendGuard({
    ledgerPath: ledgerPath ?? new URL('spend/ledger.jsonl', root).pathname,
    config: config ?? loadConfig(),
  });
}

/**
 * Run one paid call under the guard: reserve worst case, run, settle the measured cost.
 * `run` returns { result, usd, model, units, note, measured_usd, computed_usd }.
 * If `run` throws before any cost is known, the reservation is released and the error rethrown.
 */
export async function paidCall(guard, { bucket, worstCaseUsd, label }, run) {
  const handle = guard.reserve({ bucket, worstCaseUsd, label });
  let out;
  try {
    out = await run(handle);
  } catch (e) {
    if (e && e.costKnownUsd !== undefined) {
      guard.settle(handle, { usd: e.costKnownUsd, note: `error after spend: ${String(e.message).slice(0, 120)}` });
    } else {
      guard.release(handle, `call failed before spend: ${String(e.message).slice(0, 120)}`);
    }
    throw e;
  }
  guard.settle(handle, out);
  return out.result;
}
