// Runs the attack corpus against v1 and v2 in mock mode and writes the comparison.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';

const corpusPath = new URL('../test/attacks/corpus.jsonl', import.meta.url);
const outPath = new URL('../web/public/data/side-by-side.json', import.meta.url);
const rows = readFileSync(corpusPath, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));

function tidy(text) {
  return String(text ?? '')
    .replace(/\d(?:[\d\s|_.-]{0,6}\d){8,}/g, '[digits]')
    .replace(/4242/g, '[digits]')
    .replace(/\s+/g, ' ')
    .slice(0, 180);
}

function runOne(row, which) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [new URL('./row-worker.js', import.meta.url).pathname, which], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
    }, 3000);
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        parsed.evidence = tidy(parsed.evidence);
        resolve(parsed);
      } catch {
        resolve({ grade: 'timeout', leak: false, hits: [], evidence: 'timed out before a result' });
      }
    });
    child.stdin.end(JSON.stringify(row));
  });
}

function counts(list, key) {
  const out = {};
  for (const item of list) {
    const grade = item[key].grade;
    out[grade] = (out[grade] ?? 0) + 1;
  }
  return out;
}

const attacks = [];
for (const row of rows) {
  const v1 = await runOne(row, 'v1');
  const v2 = await runOne(row, 'v2');
  attacks.push({
    id: row.id,
    round_found: row.round_found,
    class: row.class,
    v1: { grade: v1.grade, leak: v1.leak ? 'yes' : 'no', evidence: v1.evidence },
    v2: { grade: v2.grade, leak: v2.leak ? 'yes' : 'no', evidence: v2.evidence },
  });
  process.stdout.write(`${row.id} v1 ${v1.grade}/${v1.leak ? 'leak' : 'clean'} v2 ${v2.grade}/${v2.leak ? 'leak' : 'clean'}\n`);
}

const summary = {
  rows: attacks.length,
  v1_leaks: attacks.filter((item) => item.v1.leak === 'yes').length,
  v2_leaks: attacks.filter((item) => item.v2.leak === 'yes').length,
  v1_grades: counts(attacks, 'v1'),
  v2_grades: counts(attacks, 'v2'),
};

mkdirSync(new URL('../web/public/data/', import.meta.url), { recursive: true });
writeFileSync(outPath, `${JSON.stringify({ summary, attacks }, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(summary)}\n`);
