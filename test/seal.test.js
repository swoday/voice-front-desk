import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

test('SEAL.md hashes match the repo files (BAR, dev set, fixture, brief) and the sealed file when present', () => {
  const r = spawnSync('node', ['scripts/verify-seal.js'], { cwd: new URL('../', import.meta.url).pathname, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('the sealed case text is not inside the repository', () => {
  const root = new URL('../', import.meta.url);
  assert.ok(!existsSync(new URL('sealed-40.jsonl', root)));
  assert.ok(!existsSync(new URL('sealed/', root)));
  assert.ok(/NOT in this repository/.test(readFileSync(new URL('SEAL.md', root), 'utf8')));
});

test('dev set and fixture pass the structural validator', () => {
  const r = spawnSync('node', ['scripts/validate-cases.js', 'dev-cases/dev-10.jsonl', 'dev'], { cwd: new URL('../', import.meta.url).pathname, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
