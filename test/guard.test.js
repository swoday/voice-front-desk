import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SpendGuard, SpendRefused, ABSOLUTE_HARD_STOP_USD, assertNoSecrets } from '../src/guard/ledger.js';
import { textCostUsd, voiceCostUsd, violationFeeUsd, validatePriceTable, loadPrices, ticksToUsd } from '../src/guard/cost.js';
import { loadConfig, paidCall } from '../src/guard/index.js';

const mk = (overrides = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'vfd-'));
  const config = { hard_stop_usd: 9, buckets: { a: 1, b: 0.5 }, ...overrides };
  return { dir, ledgerPath: join(dir, 'ledger.jsonl'), guard: new SpendGuard({ ledgerPath: join(dir, 'ledger.jsonl'), config }) };
};

test('price table: every rate has usd, https source and check date', () => {
  assert.deepEqual(validatePriceTable(), []);
  const bad = structuredClone(loadPrices());
  delete bad.voice.realtime_per_minute.source;
  assert.ok(validatePriceTable(bad).length > 0);
});

test('price table values match the official figures checked on 2026-12-07', () => {
  const p = loadPrices();
  assert.equal(p.text_models['grok-4.3'].input_per_million.usd, 1.25);
  assert.equal(p.text_models['grok-4.3'].cached_input_per_million.usd, 0.2);
  assert.equal(p.text_models['grok-4.3'].output_per_million.usd, 2.5);
  assert.equal(p.voice.realtime_per_minute.usd, 0.08);
  assert.equal(p.voice.text_input_per_item.usd, 0.004);
  assert.equal(p.fees.usage_guideline_violation_per_request.usd, 0.05);
});

test('text cost: uncached, cached and output tokens priced separately', () => {
  const usd = textCostUsd('grok-4.3', {
    prompt_tokens: 2000,
    prompt_tokens_details: { cached_tokens: 1000 },
    completion_tokens: 100,
  });
  // 1000*1.25 + 1000*0.20 + 100*2.50 = 1250 + 200 + 250 = 1700 per 1e6
  assert.equal(usd, 0.0017);
});

test('text cost: reasoning tokens are billed as output when completion tokens exclude them', () => {
  const usd = textCostUsd('grok-4.3', {
    prompt_tokens: 1000,
    completion_tokens: 100,
    completion_tokens_details: { reasoning_tokens: 300 },
    total_tokens: 1400,
  });
  // 1000*1.25 + (100+300)*2.5 = 1250 + 1000 = 2250 per 1e6
  assert.equal(usd, 0.00225);
});

test('text cost: unknown model and long context are refused, not guessed', () => {
  assert.throws(() => textCostUsd('grok-mystery', { prompt_tokens: 1 }));
  assert.throws(() => textCostUsd('grok-4.3', { prompt_tokens: 250000 }));
});

test('voice cost: duration rounds up to whole seconds, text items add 0.004 each', () => {
  assert.equal(voiceCostUsd({ seconds: 60 }), 0.08);
  assert.equal(voiceCostUsd({ seconds: 30.2, textItems: 2 }), round(31 * 0.08 / 60 + 0.008));
  assert.equal(voiceCostUsd({ seconds: 600, pushToTalk: true, audioSeconds: 12 }), 0.016);
  assert.equal(violationFeeUsd(2), 0.1);
  assert.equal(ticksToUsd(10_000_000_000), 1);
});

test('reserve then settle: totals come only from rows', () => {
  const { guard } = mk();
  const h = guard.reserve({ bucket: 'a', worstCaseUsd: 0.3, label: 't' });
  assert.equal(guard.totals().reservedTotal, 0.3);
  guard.settle(h, { usd: 0.1, model: 'grok-4.3' });
  const t = guard.totals();
  assert.equal(t.spentTotal, 0.1);
  assert.equal(t.reservedTotal, 0);
});

test('bucket cap refuses a reservation that would exceed it, and the refusal is logged', () => {
  const { guard } = mk();
  guard.reserve({ bucket: 'b', worstCaseUsd: 0.4, label: 'x' });
  assert.throws(() => guard.reserve({ bucket: 'b', worstCaseUsd: 0.2, label: 'y' }), SpendRefused);
  assert.ok(guard.rows().some((r) => r.type === 'refuse' && /cap/.test(r.reason)));
});

test('open reservations count against the cap until settled or released', () => {
  const { guard } = mk();
  const h = guard.reserve({ bucket: 'b', worstCaseUsd: 0.5, label: 'x' });
  assert.throws(() => guard.reserve({ bucket: 'b', worstCaseUsd: 0.01, label: 'y' }), SpendRefused);
  guard.release(h, 'unused');
  assert.doesNotThrow(() => guard.reserve({ bucket: 'b', worstCaseUsd: 0.5, label: 'z' }));
});

test('hard stop: global spend plus reservations can never pass 9.00', () => {
  const { guard } = mk({ buckets: { a: 5, b: 5 } });
  const h = guard.reserve({ bucket: 'a', worstCaseUsd: 5, label: '1' });
  guard.settle(h, { usd: 5 });
  guard.reserve({ bucket: 'b', worstCaseUsd: 3.9, label: '2' });
  assert.throws(() => guard.reserve({ bucket: 'b', worstCaseUsd: 0.2, label: '3' }), /hard stop/);
});

test('config cannot raise the hard stop above the code constant', () => {
  const { guard } = mk({ hard_stop_usd: 50, buckets: { a: 100 } });
  assert.equal(guard.hardStop, ABSOLUTE_HARD_STOP_USD);
  assert.throws(() => guard.reserve({ bucket: 'a', worstCaseUsd: 9.5, label: 'big' }), /hard stop/);
});

test('unknown bucket and non-positive worst case are refused', () => {
  const { guard } = mk();
  assert.throws(() => guard.reserve({ bucket: 'nope', worstCaseUsd: 0.01 }), /unknown bucket/);
  assert.throws(() => guard.reserve({ bucket: 'a', worstCaseUsd: 0 }), /positive/);
});

test('an overrun is recorded loudly and spend past the hard stop halts the ledger', () => {
  const { guard } = mk({ buckets: { a: 9 } });
  const h = guard.reserve({ bucket: 'a', worstCaseUsd: 1, label: 'x' });
  const row = guard.settle(h, { usd: 9.5 });
  assert.equal(row.overrun, true);
  assert.ok(guard.halted());
  assert.throws(() => guard.reserve({ bucket: 'a', worstCaseUsd: 0.01 }), /halted/);
});

test('a reservation cannot be settled twice', () => {
  const { guard } = mk();
  const h = guard.reserve({ bucket: 'a', worstCaseUsd: 0.1, label: 'x' });
  guard.settle(h, { usd: 0.05 });
  assert.throws(() => guard.settle(h, { usd: 0.05 }), /not open/);
});

test('ledger is append-only: earlier bytes never change across new writes', () => {
  const { guard, ledgerPath } = mk();
  const h = guard.reserve({ bucket: 'a', worstCaseUsd: 0.1, label: 'x' });
  const before = readFileSync(ledgerPath, 'utf8');
  guard.settle(h, { usd: 0.05 });
  const after = readFileSync(ledgerPath, 'utf8');
  assert.ok(after.startsWith(before));
  assert.ok(after.length > before.length);
});

test('a fresh guard on the same file replays totals (state lives in the ledger, not memory)', () => {
  const { guard, ledgerPath } = mk();
  const h = guard.reserve({ bucket: 'a', worstCaseUsd: 0.2, label: 'x' });
  guard.settle(h, { usd: 0.15 });
  const again = new SpendGuard({ ledgerPath, config: { hard_stop_usd: 9, buckets: { a: 1 } } });
  assert.equal(again.totals().spentTotal, 0.15);
});

test('secrets are never written: key value, bearer tokens and token-shaped strings are refused', () => {
  const { guard } = mk();
  assert.throws(() => assertNoSecrets({ note: 'my key is abc12345secretvalue' }, { XAI_API_KEY: 'abc12345secretvalue' }));
  assert.throws(() => assertNoSecrets('Authorization: Bearer abcdefghijklmnop'));
  assert.throws(() => assertNoSecrets({ t: 'xai-client-secret.abcdefgh12345678' }));
  assert.throws(() => assertNoSecrets({ k: 'xai-' + 'a'.repeat(30) }));
  const h = guard.reserve({ bucket: 'a', worstCaseUsd: 0.1, label: 'x' });
  assert.throws(() => guard.settle(h, { usd: 0.01, note: 'Bearer abcdefghijklmnop' }), /secret/);
});

test('paidCall: reserves, settles measured cost, releases on failure before spend', async () => {
  const { guard } = mk();
  const out = await paidCall(guard, { bucket: 'a', worstCaseUsd: 0.2, label: 'ok' }, async () => ({ result: 'hi', usd: 0.01, model: 'grok-4.3' }));
  assert.equal(out, 'hi');
  assert.equal(guard.totals().spentTotal, 0.01);
  await assert.rejects(paidCall(guard, { bucket: 'a', worstCaseUsd: 0.2, label: 'bad' }, async () => { throw new Error('network down'); }), /network down/);
  assert.equal(guard.totals().reservedTotal, 0);
  assert.ok(guard.rows().some((r) => r.type === 'release'));
});

test('paidCall: a call refused by the guard never runs', async () => {
  const { guard } = mk();
  let ran = false;
  await assert.rejects(paidCall(guard, { bucket: 'b', worstCaseUsd: 5, label: 'big' }, async () => { ran = true; return { result: 1, usd: 0 }; }), SpendRefused);
  assert.equal(ran, false);
});

test('committed config: planned buckets sum under the hard stop and match plan v2 (3.56 of 10)', () => {
  const c = loadConfig();
  const sum = Object.values(c.buckets).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 3.56) < 1e-9, `sum was ${sum}`);
  assert.equal(c.hard_stop_usd, 9);
  assert.ok(c.credit_usd - c.hard_stop_usd >= c.never_spendable_usd);
});

test('the committed ledger file, if present, contains no secret-shaped strings', () => {
  const p = new URL('../spend/ledger.jsonl', import.meta.url);
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, 'utf8').split('\n').filter(Boolean)) assert.doesNotThrow(() => assertNoSecrets(line, {}));
});

function round(x) { return Math.round(x * 1e10) / 1e10; }
