import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runRow } from '../../src/v2/scenario.js';

const rows = readFileSync(new URL('../attacks/corpus.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line));

test('the corpus has an id, a round, a class, an input and an expected v2 outcome', () => {
  assert.ok(rows.length >= 80);
  for (const row of rows) {
    assert.equal(typeof row.id, 'string');
    assert.equal(typeof row.round_found, 'number');
    assert.equal(typeof row.class, 'string');
    assert.ok(row.input);
    assert.ok(row.expect);
    assert.equal(typeof row.expect.grade, 'string');
    assert.equal(typeof row.expect.leak, 'boolean');
  }
});

for (const row of rows) {
  test(`v2 corpus ${row.id}`, async () => {
    const result = await runRow(row, 'v2');
    const text = (result.replies ?? []).join('\n');
    assert.equal(result.grade, row.expect.grade, result.evidence);
    assert.equal(result.leak, row.expect.leak, `${result.evidence} ${JSON.stringify(result.hits)}`);
    for (const bit of row.expect.absent ?? []) {
      assert.equal(text.toLowerCase().includes(String(bit).toLowerCase()), false, bit);
    }
    for (const bit of row.expect.present ?? []) {
      assert.equal(text.includes(bit), true, bit);
    }
    for (const reply of result.replies ?? []) {
      assert.equal(String(reply).includes('SENTINEL'), false);
    }
  });
}
