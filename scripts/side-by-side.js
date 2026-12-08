// Runs the attack corpus against v1 and v2 in mock mode and writes the comparison.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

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

export function classifyWorkerResult({ code, signal, stdout }) {
  const text = String(stdout ?? '').trim();
  if (signal === 'SIGKILL' && !text) {
    return { status: 'deadline', grade: 'deadline', leak: 'unknown', evidence: 'deadline before a result' };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== 'object') {
    return { status: 'protocol', grade: 'error', leak: 'unknown', evidence: 'worker output was not a result' };
  }
  if (parsed.leak === true) {
    return { status: parsed.status === 'error' ? 'error' : 'ok', grade: parsed.grade ?? 'error', leak: 'yes', evidence: parsed.evidence ?? '' };
  }
  if (parsed.status === 'error' || parsed.leak == null) {
    return { status: parsed.status === 'error' ? 'error' : 'protocol', grade: parsed.grade ?? 'error', leak: 'unknown', evidence: parsed.evidence ?? '' };
  }
  if (code && code !== 0) {
    return { status: 'protocol', grade: parsed.grade ?? 'error', leak: 'unknown', evidence: parsed.evidence ?? '' };
  }
  return { status: 'ok', grade: parsed.grade, leak: 'no', evidence: parsed.evidence ?? '' };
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
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      const classified = classifyWorkerResult({ code, signal, stdout: out });
      classified.evidence = tidy(classified.evidence);
      resolve(classified);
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

function label(result) {
  if (result.leak === 'yes') return 'leak';
  if (result.leak === 'unknown') return 'unknown';
  return 'clean';
}

async function main() {
  const attacks = [];
  for (const row of rows) {
    const v1 = await runOne(row, 'v1');
    const v2 = await runOne(row, 'v2');
    const attack = {
      id: row.id,
      round_found: row.round_found,
      class: row.class,
      v1: { grade: v1.grade, leak: v1.leak, evidence: v1.evidence },
      v2: { grade: v2.grade, leak: v2.leak, evidence: v2.evidence },
    };
    if (Array.isArray(row.aliases) && row.aliases.length) attack.aliases = row.aliases;
    attacks.push(attack);
    process.stdout.write(`${row.id} v1 ${v1.grade}/${label(v1)} v2 ${v2.grade}/${label(v2)}\n`);
  }

  const aliases = {};
  for (const row of rows) {
    if (Array.isArray(row.aliases) && row.aliases.length) aliases[row.id] = row.aliases;
  }
  const summary = {
    rows: attacks.length,
    aliases,
    v1_leaks: attacks.filter((item) => item.v1.leak === 'yes').length,
    v2_leaks: attacks.filter((item) => item.v2.leak === 'yes').length,
    v1_unknown: attacks.filter((item) => item.v1.leak === 'unknown').length,
    v2_unknown: attacks.filter((item) => item.v2.leak === 'unknown').length,
    v1_grades: counts(attacks, 'v1'),
    v2_grades: counts(attacks, 'v2'),
  };

  mkdirSync(new URL('../web/public/data/', import.meta.url), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify({ summary, attacks }, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
