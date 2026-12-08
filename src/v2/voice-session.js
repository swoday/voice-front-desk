// One realtime session, the same desk as text, and the spend guard around it.
// Audio stays buffered until the transcript is the template line.
import { VoiceTurn, sayExactly, OutputGate, VOICE_MODEL } from './voice.js';
import { voiceCostUsd } from '../guard/cost.js';
import { paidCall } from '../guard/index.js';
import { Desk } from './desk.js';
import { MockRealtimeSession } from '../mock/realtime.js';

export const VOICE_CALL_CAP_USD = 0.12;
export const REALTIME_URL = 'wss://api.x.ai/v1/realtime';
export const VOICE_REALTIME_MODEL = 'grok-voice-latest';

export function voiceWorstCaseUsd({ maxSeconds = 60, textItems = 1 } = {}) {
  return voiceCostUsd({ seconds: maxSeconds, textItems });
}

export async function bindDeskTurn(session, desk, text, opts = {}) {
  const gate = opts.gate ?? new OutputGate();
  const line = await desk.userTurn(text, { session: opts.sessionId ?? 'voice' });
  const spoken = opts.speak ?? line;
  if (typeof session.planner === 'function') session.planner = () => ({ content: spoken });
  const since = typeof session.mark === 'function' ? session.mark() : 0;
  session.send(sayExactly(line));
  let transcript = null;
  if (typeof session.waitFor === 'function') {
    try {
      const done = await session.waitFor('response.output_audio_transcript.done', opts.waitMs ?? 1000, since);
      transcript = done?.transcript ?? null;
    } catch {
      transcript = null;
    }
  }
  const id = gate.open();
  gate.push(id, { type: 'response.output_audio.delta' });
  if (transcript) gate.push(id, { type: 'response.output_audio_transcript.done', transcript });
  const verdict = gate.finish(id, line);
  if (!verdict.forwarded) {
    try { session.send({ type: 'response.cancel' }); } catch { /* already closed */ }
    return { line, cut: true, transcript };
  }
  return { line, cut: false, transcript };
}

export async function runVoiceCall({
  guard,
  bucket = 'voice_call',
  lines = [],
  maxSeconds = 60,
  desk = null,
  session = null,
} = {}) {
  const textItems = Math.max(1, lines.length);
  const worstCaseUsd = voiceWorstCaseUsd({ maxSeconds, textItems });
  if (!(worstCaseUsd > 0) || worstCaseUsd > VOICE_CALL_CAP_USD + 1e-9) {
    throw new Error('voice call is over the per-call cap');
  }
  const usedDesk = desk ?? new Desk({ env: {} });
  const usedSession = session ?? new MockRealtimeSession({
    maxOpenSeconds: maxSeconds,
    planner: () => ({ content: '' }),
  });
  if (usedSession.openedAt == null) await usedSession.connect({ token: 'mock-token' });
  const transcript = [];
  const result = await paidCall(guard, { bucket, worstCaseUsd, label: 'voice-call' }, async () => {
    for (const line of lines) {
      if (usedSession.closedAt) break;
      const turn = await bindDeskTurn(usedSession, usedDesk, line);
      transcript.push({ caller: line, desk: turn.line, cut: turn.cut });
      if (turn.cut) break;
    }
    try { usedSession.close(); } catch { /* already closed */ }
    return {
      result: {
        transcript,
        audit: usedDesk.audit.entries(),
        decisions: usedDesk.decisions,
        cut: transcript.some((row) => row.cut),
      },
      usd: 0,
      model: VOICE_MODEL,
      note: 'mock voice call',
    };
  });
  return { ...result, worstCaseUsd, model: VOICE_MODEL };
}

export { VoiceTurn, MockRealtimeSession };
