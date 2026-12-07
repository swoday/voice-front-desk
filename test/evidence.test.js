import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { redact } from '../src/xai.js';
import { assertNoSecrets } from '../src/guard/ledger.js';

test('redact removes the API key value, ephemeral tokens and key-shaped strings', () => {
  const saved = process.env.XAI_API_KEY;
  process.env.XAI_API_KEY = 'unit-test-fake-key-123456';
  try {
    const out = redact('hello unit-test-fake-key-123456 and xai-client-secret.abc123DEF456 and xai-' + 'z'.repeat(30));
    assert.ok(!out.includes('unit-test-fake-key-123456'));
    assert.ok(!out.includes('abc123DEF456'));
    assert.ok(!/xai-z{30}/.test(out));
  } finally {
    if (saved === undefined) delete process.env.XAI_API_KEY; else process.env.XAI_API_KEY = saved;
  }
});

test('saved smoke evidence contains no secrets (checked against the live key value when present)', () => {
  const dir = new URL('../spend/smoke/', import.meta.url);
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) assert.doesNotThrow(() => assertNoSecrets(readFileSync(new URL(f, dir), 'utf8')), f);
});

test('the repo sources never reference a concrete key value', () => {
  for (const f of ['../src/xai.js', '../src/realtime.js', '../src/guard/ledger.js']) {
    assert.ok(!/xai-[A-Za-z0-9_-]{20,}/.test(readFileSync(new URL(f, import.meta.url), 'utf8')), f);
  }
});
