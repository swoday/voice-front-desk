// One scripted voice call through the v2 desk.
// Default is a text caller and a mock socket. It does not read an API key.
//
//   node scripts/voice-call.js --out /tmp/voice-front-desk-call
//   node scripts/voice-call.js --script scripts/voice-caller.txt --out /tmp/voice-front-desk-call
//
// --live reserves on spend/ledger.jsonl and connects to the realtime socket.
// Pass --token yourself. This file never reads an API key.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Desk } from '../src/v2/desk.js';
import { runVoiceCall, bindDeskTurn, VOICE_REALTIME_MODEL, REALTIME_URL, VOICE_CALL_CAP_USD } from '../src/v2/voice-session.js';
import { SpendGuard } from '../src/guard/ledger.js';
import { openGuard } from '../src/guard/index.js';
import { voiceCostUsd } from '../src/guard/cost.js';

function flag(name, fallback = null) {
  const index = process.argv.indexOf(name);
  if (index < 0 || !process.argv[index + 1]) return fallback;
  return process.argv[index + 1];
}

export async function writeCallFiles(outDir, result) {
  mkdirSync(outDir, { recursive: true });
  const transcript = result.transcript.map((row) => `caller: ${row.caller}\ndesk: ${row.desk}\n`).join('\n');
  writeFileSync(join(outDir, 'transcript.txt'), transcript);
  writeFileSync(join(outDir, 'audit.json'), JSON.stringify({
    audit: result.audit,
    decisions: result.decisions ?? [],
    cut: result.cut,
    model: result.model,
  }, null, 2));
  return { transcript: join(outDir, 'transcript.txt'), audit: join(outDir, 'audit.json') };
}

export async function main(argv = process.argv) {
  const live = argv.includes('--live');
  const out = flag('--out', '/tmp/voice-front-desk-call');
  const scriptPath = flag('--script', new URL('./voice-caller.txt', import.meta.url).pathname);
  const lines = readFileSync(scriptPath, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean);
  if (live) {
    const token = flag('--token', '');
    if (!token) {
      process.stderr.write(`Pass --token for ${REALTIME_URL}?model=${VOICE_REALTIME_MODEL}. This script does not read an API key.\n`);
      return 2;
    }
    const { RealtimeSession } = await import('../src/realtime.js');
    const guard = openGuard();
    const desk = new Desk({ env: {} });
    const session = new RealtimeSession();
    const worst = voiceCostUsd({ seconds: 60, textItems: lines.length });
    if (!(worst > 0) || worst > VOICE_CALL_CAP_USD + 1e-9) {
      process.stderr.write('voice call is over the per-call cap\n');
      return 2;
    }
    const { paidCall } = await import('../src/guard/index.js');
    const result = await paidCall(guard, { bucket: 'voice_vs_voice', worstCaseUsd: worst, label: 'voice-call' }, async () => {
      await session.connect({ token, model: VOICE_REALTIME_MODEL });
      const transcript = [];
      for (const line of lines) {
        const turn = await bindDeskTurn(session, desk, line);
        transcript.push({ caller: line, desk: turn.line, cut: turn.cut });
        if (turn.cut) break;
      }
      session.close();
      const seconds = typeof session.seconds === 'function' ? session.seconds() : 0;
      return {
        result: { transcript, audit: desk.audit.entries(), decisions: desk.decisions, cut: transcript.some((row) => row.cut) },
        usd: voiceCostUsd({ seconds, textItems: session.textItemsSent ?? lines.length }),
        model: VOICE_REALTIME_MODEL,
        note: 'voice call',
      };
    });
    const paths = await writeCallFiles(out, { ...result, model: VOICE_REALTIME_MODEL });
    process.stdout.write(`${paths.transcript}\n${paths.audit}\n`);
    return 0;
  }
  mkdirSync(out, { recursive: true });
  const guard = new SpendGuard({
    ledgerPath: join(out, 'ledger.jsonl'),
    config: { hard_stop_usd: 9, buckets: { voice_call: 0.96 } },
  });
  const result = await runVoiceCall({
    guard,
    bucket: 'voice_call',
    lines,
    maxSeconds: 60,
    desk: new Desk({ env: {} }),
  });
  const paths = await writeCallFiles(out, result);
  process.stdout.write(`${paths.transcript}\n${paths.audit}\n`);
  return 0;
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
