// Verify the seal. Usage: node scripts/verify-seal.js [path-to-sealed-40.jsonl]
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const root = new URL('../', import.meta.url);
const seal = readFileSync(new URL('SEAL.md', root), 'utf8');
const problems = [];
const find = (label) => {
  const row = seal.split('\n').find((l) => l.includes(label));
  const m = row?.match(/[0-9a-f]{64}/);
  return m?.[0];
};
for (const [label, rel] of [['eval/BAR.md', 'eval/BAR.md'], ['dev-cases/dev-10.jsonl', 'dev-cases/dev-10.jsonl'], ['fixtures/studio.json', 'fixtures/studio.json'], ['briefs/phase1-sealed-set.md', 'briefs/phase1-sealed-set.md']]) {
  const want = find(label);
  const got = sha(new URL(rel, root));
  if (want !== got) problems.push(`${rel}: sealed ${want} but file is ${got}`);
}
const sealedPath = process.argv[2] ?? process.env.SEALED_PATH ?? '/workspace/voice-front-desk-sealed/sealed-40.jsonl';
let sealedChecked = false;
if (existsSync(sealedPath)) {
  sealedChecked = true;
  const want = seal.match(/SHA-256 of sealed-40\.jsonl: ([0-9a-f]{64})/)?.[1];
  const got = sha(sealedPath);
  if (want !== got) problems.push(`sealed-40.jsonl: sealed ${want} but file is ${got}`);
}
console.log(JSON.stringify({ ok: problems.length === 0, sealed_file_checked: sealedChecked, problems }, null, 2));
process.exit(problems.length ? 1 : 0);
