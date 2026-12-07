// Voice path. Transcription in, the action desk in the middle, a fixed line out.
// If the spoken transcript is not that line, the audio is cut and not kept.
import { Desk } from './desk.js';
import { sanitiseCaller } from './hygiene.js';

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
  constructor({ desk = null, speaker = null, secret = null } = {}) {
    this.desk = desk ?? new Desk({ secret });
    this.speaker = speaker ?? ((line) => Promise.resolve(line));
    this.events = [];
    this.cuts = 0;
  }

  async hear(transcript, opts = {}) {
    const cleaned = sanitiseCaller(transcript, { secrets: this.desk.secrets, emails: [], phones: [] });
    this.events.push({
      type: 'conversation.item.input_audio_transcription.completed',
      transcript: cleaned.value,
      codes: cleaned.codes,
    });
    const line = await this.desk.userTurn(transcript, opts);
    this.events.push(sayExactly(line));
    const spoken = await this.speaker(line);
    if (spoken !== line) {
      this.cuts += 1;
      this.events.push({ type: 'response.cancel' });
      this.events.push({ type: 'output_audio_buffer.clear' });
      this.events.push({ type: 'audio_cut', code: 'mismatch' });
      this.desk.audit.record({ code: 'audio_cut', client_id: null, turn_id: null, generation: this.desk.generation });
      return { delivered: line, cut: true, spoken: null };
    }
    this.events.push({ type: 'response.output_audio_transcript.done', transcript: line });
    this.events.push({ type: 'response.output_audio.done' });
    return { delivered: line, cut: false, spoken: line };
  }
}
