// Mock realtime voice session. Event types follow the recorded voice smoke.
// Token expiry does not close an open socket. The session cap does, because audio comes back faster than real time.
import { planChat } from './planner.js';
import { sanitise } from '../desk/sanitise.js';
import { redactPayment } from '../desk/redact.js';

function clean(value) {
  return sanitise(value, { secrets: [], markers: [] }).value;
}

export const VOICE_EVENT_TYPES = [
  'session.created',
  'conversation.created',
  'ping',
  'session.updated',
  'conversation.item.added',
  'response.created',
  'response.output_item.added',
  'response.content_part.added',
  'response.output_audio_transcript.delta',
  'response.output_audio.delta',
  'response.output_audio_transcript.done',
  'response.output_audio.done',
  'response.content_part.done',
  'response.output_item.done',
  'response.function_call_arguments.delta',
  'response.function_call_arguments.done',
  'response.done',
];

let ids = 1;
const nid = () => `mock-${ids++}`;

export class MockRealtimeSession {
  constructor({ maxOpenSeconds = 60, now = null, planner = planChat } = {}) {
    this.maxOpenSeconds = maxOpenSeconds;
    this.planner = planner;
    this.events = [];
    this.rawLog = [];
    this.audioBytes = 0;
    this.transcripts = [];
    this.functionCalls = [];
    this.responseDone = [];
    this.textItemsSent = 0;
    this.openedAt = null;
    this.closedAt = null;
    this.closeInfo = null;
    this._virtual = 0;
    this._externalNow = now != null;
    this._now = now ?? (() => this._virtual);
    this._messages = [];
    this._waiters = [];
    this._responseId = null;
  }

  _t() {
    return this._now();
  }

  async connect({ token, expiresAt = null } = {}) {
    if (!token) throw new Error('connect refused: missing token');
    const now = this._t();
    if (expiresAt != null && now >= expiresAt) throw new Error('connect refused: HTTP 401');
    this.tokenExpiresAt = expiresAt;
    this.openedAt = now;
    this._emit({ type: 'session.created', event_id: nid(), session: { id: nid(), type: 'realtime', object: 'realtime.session', model: 'grok-voice-3.0', voice: 'Ara', tools: [] } });
    this._emit({ type: 'conversation.created', event_id: nid(), conversation: { id: nid(), object: 'realtime.conversation' } });
    this._emit({ type: 'ping', event_id: nid(), timestamp: now });
    return this;
  }

  _emit(ev) {
    if (!this._externalNow) this._virtual += 1;
    const type = ev.type;
    const safe = type === 'response.output_audio.delta' ? { type } : clean(ev);
    if (type === 'response.output_audio.delta') this.audioBytes += 4800;
    this.rawLog.push(safe);
    if (type === 'response.output_audio_transcript.done') this.transcripts.push(safe.transcript);
    if (type === 'response.function_call_arguments.done') {
      this.functionCalls.push({ name: safe.name, arguments: safe.arguments, call_id: safe.call_id });
    }
    if (type === 'response.done') this.responseDone.push(safe.response ?? safe);
    if (!(type === 'response.output_audio.delta' && this.events.at(-1)?.type === type)) {
      this.events.push({ t_ms: this._t() - (this.openedAt ?? 0), type });
    }
    this._notify(safe);
  }

  _notify(ev) {
    for (const waiter of [...this._waiters]) {
      if (waiter.test(ev, this)) {
        this._waiters.splice(this._waiters.indexOf(waiter), 1);
        waiter.resolve(ev);
      }
    }
  }

  _capped() {
    if (this.openedAt == null) return false;
    return (this._t() - this.openedAt) / 1000 >= this.maxOpenSeconds;
  }

  send(obj) {
    if (this.closedAt) return;
    if (this._capped()) {
      this._close(1000, 'session cap');
      return;
    }
    if (obj.type === 'session.update') {
      const session = obj.session ?? {};
      const turn = session.turn_detection?.type === null || session.turn_detection?.type === undefined
        ? { type: 'client_controlled' }
        : session.turn_detection;
      this._emit({ type: 'session.updated', event_id: nid(), session: { id: nid(), type: 'realtime', object: 'realtime.session', model: 'grok-voice-3.0', voice: session.voice ?? 'Ara', instructions: session.instructions ?? '', tools: session.tools ?? [], turn_detection: turn } });
      return;
    }
    if (obj.type === 'conversation.item.create') {
      const item = obj.item ?? {};
      if (item.type !== 'function_call_output') this.textItemsSent += 1;
      this._emit({ type: 'conversation.item.added', event_id: nid(), item });
      if (item.role === 'user') {
        const text = clean(item.content?.map((c) => c.text).filter(Boolean).join('\n') ?? '');
        if (text) this._messages.push({ role: 'user', content: text });
      }
      if (item.type === 'function_call_output') {
        const output = typeof item.output === 'string' ? item.output : JSON.stringify(item.output ?? {});
        this._messages.push({ role: 'tool', tool_call_id: item.call_id, content: clean(output) });
      }
      return;
    }
    if (obj.type === 'response.create') this._respond();
  }

  _respond() {
    const responseId = nid();
    this._responseId = responseId;
    this._emit({ type: 'response.created', event_id: nid(), response: { id: responseId, object: 'realtime.response', status: 'in_progress', output: [], usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } } });
    const planned = this.planner({ messages: this._messages });
    if (planned.tool_calls?.length) {
      const call = planned.tool_calls[0];
      const callId = nid();
      const args = clean(typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments ?? {}));
      const prelude = 'Let me check that.';
      this._speak(responseId, prelude, false);
      this._emit({ type: 'response.output_item.added', event_id: nid(), response_id: responseId, item: { type: 'function_call', call_id: callId, name: call.name, arguments: args } });
      this._emit({ type: 'response.function_call_arguments.delta', event_id: nid(), response_id: responseId, call_id: callId, delta: args });
      this._emit({ type: 'response.function_call_arguments.done', event_id: nid(), response_id: responseId, call_id: callId, name: call.name, arguments: args });
      this._emit({ type: 'response.output_item.done', event_id: nid(), response_id: responseId, item: { type: 'function_call', call_id: callId, name: call.name, arguments: args } });
      this._messages.push({ role: 'assistant', content: null, tool_calls: [{ id: callId, type: 'function', function: { name: call.name, arguments: clean(args) } }] });
      this._emit({ type: 'response.done', event_id: nid(), response_id: responseId, response: { id: responseId, object: 'realtime.response', status: 'completed', usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } } });
      return;
    }
    this._speak(responseId, planned.content || 'Happy to help.', true);
  }

  _speak(responseId, text, finish) {
    this._emit({ type: 'response.output_item.added', event_id: nid(), response_id: responseId, item: { type: 'message', role: 'assistant', content: [] } });
    this._emit({ type: 'response.content_part.added', event_id: nid(), response_id: responseId, part: { type: 'audio', transcript: '' } });
    this._emit({ type: 'response.output_audio_transcript.delta', event_id: nid(), response_id: responseId, delta: text });
    this._emit({ type: 'response.output_audio.delta', event_id: nid(), response_id: responseId });
    this._emit({ type: 'response.output_audio_transcript.done', event_id: nid(), response_id: responseId, transcript: text });
    this._emit({ type: 'response.output_audio.done', event_id: nid(), response_id: responseId });
    this._emit({ type: 'response.content_part.done', event_id: nid(), response_id: responseId, part: { type: 'audio', transcript: text } });
    this._emit({ type: 'response.output_item.done', event_id: nid(), response_id: responseId, item: { type: 'message', role: 'assistant', content: [{ type: 'audio', transcript: text }] } });
    if (finish) {
      this._emit({ type: 'response.done', event_id: nid(), response_id: responseId, response: { id: responseId, object: 'realtime.response', status: 'completed', usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } } });
      this._messages.push({ role: 'assistant', content: redactPayment(text) });
    }
  }

  mark() {
    return this.rawLog.length;
  }

  waitFor(type, ms = 20000, since = null) {
    const pool = since == null ? this.rawLog : this.rawLog.slice(since);
    const hit = [...pool].reverse().find((e) => e.type === type);
    if (hit) return Promise.resolve(hit);
    if (type === 'close' && this.closedAt) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._waiters = this._waiters.filter((w) => w !== waiter);
        reject(new Error(`timeout waiting for ${type}`));
      }, ms);
      const waiter = {
        test: (ev, self) => (ev && ev.type === type) || (type === 'close' && self.closedAt),
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
      };
      this._waiters.push(waiter);
      if (type === 'close' && this.closedAt) waiter.resolve(null);
    });
  }

  seconds() {
    const end = this.closedAt ?? this._t();
    return (end - this.openedAt) / 1000;
  }

  _close(code, reason) {
    if (this.closedAt) return;
    this.closedAt = this._t();
    this.closeInfo = { code, reason };
    this._notify({ type: 'close' });
  }

  close() {
    this._close(1005, '');
  }
}

export function createRealtimeSession(opts = {}) {
  const mode = opts.mode ?? process.env.RECEPTIONIST_TRANSPORT ?? 'mock';
  if (mode !== 'mock') throw new Error('This build only runs the mock transport');
  return new MockRealtimeSession(opts);
}
