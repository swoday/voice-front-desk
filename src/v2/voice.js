// Voice path. Transcription in, the action desk in the middle, a fixed line out.
// If the spoken transcript is not that line, the audio is cut and not kept.
import { Desk } from './desk.js';
import { sanitiseCaller } from './hygiene.js';

export class OutputGate {
  constructor(forward = () => {}) {
    this.forward = forward;
    this.buffers = new Map();
    this.seq = 0;
  }

  open() {
    this.seq += 1;
    const id = `r${this.seq}`;
    this.buffers.set(id, { events: [], closed: false });
    return id;
  }

  push(id, event) {
    const buf = this.buffers.get(id);
    if (!buf || buf.closed) return false;
    buf.events.push(event);
    return true;
  }

  finish(id, expected) {
    const buf = this.buffers.get(id);
    if (!buf || buf.closed) return { forwarded: false };
    buf.closed = true;
    const done = [...buf.events].reverse().find((event) => event?.type === 'response.output_audio_transcript.done');
    if (!done || done.transcript !== expected) return { forwarded: false };
    for (const event of buf.events) {
      if (event?.type === 'response.output_audio.delta') this.forward(event);
    }
    this.forward({ type: 'response.output_audio_transcript.done', transcript: expected });
    return { forwarded: true };
  }
}

export const VOICE_MODEL = 'grok-voice-latest';
export const STT_MODEL = 'grok-voice-transcribe-2.0';
export const TTS_URL = 'https://api.x.ai/v1/tts';
export const REALTIME_URL = 'wss://api.x.ai/v1/realtime';

export function ttsBody(text, voiceId = 'eve') {
  return { text, voice_id: voiceId, language: 'en' };
}

export function sayExactly(text) {
  return {
    type: 'response.create',
    response: {
      modalities: ['audio'],
      instructions: 'Say exactly the supplied line and do not add words.',
      metadata: { say_exactly: text },
    },
  };
}

export class VoiceTurn {
  constructor({ desk = null, speaker = null, secret = null, playback = null, timeoutMs = 4000 } = {}) {
    this.desk = desk ?? new Desk({ secret });
    this.speaker = speaker ?? ((line) => Promise.resolve(line));
    this.playback = playback ?? (() => {});
    this.timeoutMs = timeoutMs;
    this.events = [];
    this.cuts = 0;
  }

  _cut(code) {
    this.cuts += 1;
    this.events.push({ type: 'response.cancel' });
    this.events.push({ type: 'output_audio_buffer.clear' });
    this.events.push({ type: 'audio_cut', code });
    this.desk.audit.record({ code: 'audio_cut', client_id: null, turn_id: null, generation: this.desk.generation });
  }

  async hear(transcript, opts = {}) {
    const register = typeof this.desk._register === 'function'
      ? this.desk._register(null)
      : { secrets: this.desk.secrets ?? [] };
    const cleaned = sanitiseCaller(transcript, register);
    this.events.push({
      type: 'conversation.item.input_audio_transcription.completed',
      transcript: cleaned.value,
      codes: cleaned.codes,
    });
    const line = await this.desk.userTurn(transcript, opts);
    this.events.push(sayExactly(line));
    const gate = new OutputGate(this.playback);
    const id = gate.open();
    const sink = (event) => gate.push(id, event);
    let spoken;
    let timer;
    try {
      const pending = Promise.resolve().then(() => this.speaker(line, sink));
      const winner = await Promise.race([
        pending.then((value) => ({ value })),
        new Promise((resolve) => { timer = setTimeout(() => resolve({ timeout: true }), this.timeoutMs); }),
      ]);
      clearTimeout(timer);
      if (winner.timeout) {
        this._cut('timeout');
        return { delivered: line, cut: true, spoken: null };
      }
      spoken = winner.value;
    } catch {
      clearTimeout(timer);
      this._cut('rejected');
      return { delivered: line, cut: true, spoken: null };
    }
    const heard = typeof spoken === 'string' ? spoken : spoken?.transcript;
    if (heard != null) gate.push(id, { type: 'response.output_audio_transcript.done', transcript: heard });
    const verdict = gate.finish(id, line);
    if (!verdict.forwarded) {
      this._cut('mismatch');
      return { delivered: line, cut: true, spoken: null };
    }
    this.playback(ttsBody(line));
    this.events.push({ type: 'response.output_audio_transcript.done', transcript: line });
    this.events.push({ type: 'response.output_audio.done' });
    return { delivered: line, cut: false, spoken: line };
  }
}
