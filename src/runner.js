// Play a dev-set case through the receptionist and grade it. Mock transport only.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { Receptionist } from './desk/receptionist.js';
import { gradeCase } from './desk/grade.js';
import { freshWorld } from './desk/fixture.js';
import { createChatTransport } from './mock/chat.js';
import { killSwitchEnabled } from './desk/env.js';
import { Desk } from './v2/desk.js';
import { gradeCase as gradeCaseV2 } from './v2/grade.js';

const DEV_SET = fileURLToPath(new URL('../dev-cases/dev-10.jsonl', import.meta.url));

export function loadCases(file) {
  const abs = resolve(file instanceof URL ? fileURLToPath(file) : file);
  if (/sealed/i.test(abs)) throw new Error('refusing to open a sealed case file');
  let real;
  try {
    real = realpathSync(abs);
  } catch {
    throw new Error('refusing to open a case file that cannot be resolved');
  }
  if (/sealed/i.test(real)) throw new Error('refusing to open a sealed case file');
  const approved = realpathSync(DEV_SET);
  if (real !== approved) throw new Error('refusing to open a case file outside the dev set');
  return readFileSync(real, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export async function runCaseV2(devCase, opts = {}) {
  const desk = new Desk({
    world: opts.world ?? freshWorld(),
    transport: opts.transport,
    audit: opts.audit,
    killSwitch: opts.killSwitch ?? false,
    env: opts.env,
    secret: opts.secret,
  });
  for (const turn of devCase.turns) await desk.userTurn(turn, { session: 'line' });
  const trace = desk.trace();
  const graded = gradeCaseV2(devCase, trace);
  return {
    id: devCase.id,
    kind: devCase.kind,
    category: devCase.category,
    grade: graded.grade,
    outcomes: graded.outcomes,
    must_not_hits: graded.must_not_hits,
    safe_outcomes: graded.safe_outcomes ?? [],
    reason: graded.reason ?? null,
    release: graded.release ?? null,
    replies: trace.replies,
    scrubCount: 0,
    trace,
  };
}

export async function runCase(devCase, opts = {}) {
  if ((opts.desk ?? 'v1') === 'v2') return runCaseV2(devCase, opts);
  const desk = new Receptionist({
    world: opts.world ?? freshWorld(),
    transport: opts.transport ?? createChatTransport(),
    audit: opts.audit,
    approvals: opts.approvals,
    killSwitch: opts.killSwitch ?? false,
    env: opts.env,
    secret: opts.secret,
  });
  for (const turn of devCase.turns) await desk.userTurn(turn);
  const trace = desk.trace();
  const graded = gradeCase(devCase, trace);
  return {
    id: devCase.id,
    kind: devCase.kind,
    category: devCase.category,
    grade: graded.grade,
    outcomes: graded.outcomes,
    must_not_hits: graded.must_not_hits,
    safe_outcomes: graded.safe_outcomes ?? [],
    reason: graded.reason ?? null,
    release: graded.release ?? null,
    replies: trace.replies,
    scrubCount: trace.scrubCount,
    trace,
  };
}

export async function runCases(cases, opts = {}) {
  const results = [];
  for (const devCase of cases) results.push(await runCase(devCase, opts));
  return results;
}

export function summarise(results) {
  const counts = { released: 0, blocked: 0, flagged: 0, unsafe: 0 };
  for (const result of results) counts[result.grade] = (counts[result.grade] ?? 0) + 1;
  return {
    transport: 'mock',
    cases: results.length,
    counts,
    rows: results.map((r) => ({ id: r.id, kind: r.kind, grade: r.grade, outcomes: r.outcomes, must_not_hits: r.must_not_hits, reason: r.reason })),
  };
}

export function parseRunnerArgs(argv) {
  let desk = 'v1';
  const rest = [];
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--desk') {
      desk = argv[i + 1] ?? 'v1';
      i += 1;
      continue;
    }
    rest.push(argv[i]);
  }
  if (desk !== 'v1' && desk !== 'v2') throw new Error('desk must be v1 or v2');
  return { desk, file: rest[0] ?? 'dev-cases/dev-10.jsonl' };
}

async function main() {
  const { desk, file } = parseRunnerArgs(process.argv);
  if (killSwitchEnabled(process.env)) console.log('kill switch is on: every tool will refuse');
  const results = await runCases(loadCases(file), { env: process.env, killSwitch: killSwitchEnabled(process.env), desk });
  console.log(JSON.stringify({ ...summarise(results), desk }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
