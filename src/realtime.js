// Server-side realtime voice client for the smoke and eval runners. Never logs the token or the API key.
import WebSocket from 'ws';
import { redact } from './xai.js';

const URL_BASE = 'wss://api.x.ai/v1/realtime';

export class RealtimeSession {
  constructor() {
    this.events = []; // { t_ms, type, summary }
    this.rawLog = []; // full parsed events (no audio payloads kept), index aligned with mark()
    this.audioBytes = 0;
    this.transcripts = [];
    this.functionCalls = [];
    this.responseDone = [];
    this.openedAt = null;
    this.closedAt = null;
    this.closeInfo = null;
    this.textItemsSent = 0;
    this._waiters = [];
  }

  /** @param {{token?:string, model?:string, useApiKey?:boolean}} opts */
  async connect({ token, model = 'grok-voice-latest', useApiKey = false } = {}) {
    const url = `${URL_BASE}?model=${encodeURIComponent(model)}`;
    let ws;
    if (useApiKey) {
      ws = new WebSocket(url, { headers: { Authorization: `Bearer ${process.env.XAI_API_KEY}` } });
    } else {
      // Browser-style auth: ephemeral token in the subprotocol.
      ws = new WebSocket(URL_BASE, [`xai-client-secret.${token}`]);
    }
    this.ws = ws;
    this.t0 = performance.now();
    ws.on('message', (data) => this._onMessage(data));
    ws.on('close', (code, reason) => {
      this.closedAt = performance.now();
      this.closeInfo = { code, reason: redact(reason?.toString() ?? '') };
      this._notify();
    });
    ws.on('error', (e) => {
      this.events.push({ t_ms: this._t(), type: 'ws_error', summary: redact(e.message) });
      this._notify();
    });
    await new Promise((resolve, reject) => {
      ws.once('open', () => {
        this.openedAt = performance.now();
        resolve();
      });
      ws.once('error', (e) => reject(new Error('connect failed: ' + redact(e.message))));
      ws.once('unexpected-response', (_req, res) => reject(new Error(`connect refused: HTTP ${res.statusCode}`)));
    });
    return this;
  }

  _t() {
    return Math.round(performance.now() - this.t0);
  }

  _onMessage(data) {
    let ev;
    try {
      ev = JSON.parse(data.toString());
    } catch {
      this.events.push({ t_ms: this._t(), type: 'non_json', summary: String(data.length) });
      return;
    }
    const type = ev.type;
    this.rawLog.push(type === 'response.output_audio.delta' ? { type, delta: undefined } : ev);
    if (type === 'response.output_audio.delta') this.audioBytes += Buffer.from(ev.delta ?? '', 'base64').length;
    if (type === 'response.output_audio_transcript.done') this.transcripts.push(ev.transcript);
    if (type === 'response.function_call_arguments.done') this.functionCalls.push({ name: ev.name, arguments: ev.arguments, call_id: ev.call_id });
    if (type === 'response.done') this.responseDone.push(ev.response ?? ev);
    // Keep a compact trace; skip audio payloads.
    const summary = type.includes('audio.delta') ? undefined : redact(JSON.stringify(ev).slice(0, 400));
    if (!(type === 'response.output_audio.delta' && this.events.at(-1)?.type === type)) this.events.push({ t_ms: this._t(), type, summary });
    this._notify(ev);
  }

  _notify(ev) {
    for (const w of [...this._waiters]) if (w.test(ev, this)) { this._waiters.splice(this._waiters.indexOf(w), 1); w.resolve(ev); }
  }

  send(obj) {
    if (obj.type === 'conversation.item.create' && obj.item?.type !== 'function_call_output') this.textItemsSent += 1;
    this.ws.send(JSON.stringify(obj));
  }

  /** Index to pass as `since` so waitFor also sees events that arrived after this point. */
  mark() {
    return this.rawLog.length;
  }

  waitFor(type, ms = 20000, since = null) {
    if (since !== null) {
      const hit = this.rawLog.slice(since).find((e) => e.type === type);
      if (hit) return Promise.resolve(hit);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._waiters = this._waiters.filter((w) => w !== waiter);
        reject(new Error(`timeout waiting for ${type}`));
      }, ms);
      const waiter = {
        test: (ev, self) => (ev && ev.type === type) || (type === 'close' && self.closedAt),
        resolve: (v) => { clearTimeout(timer); resolve(v); },
      };
      this._waiters.push(waiter);
    });
  }

  seconds() {
    const end = this.closedAt ?? performance.now();
    return (end - this.openedAt) / 1000;
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

/** Create an ephemeral client secret (server-side, with the real key). Returns {value, expires_at, status, ms}. */
export async function createClientSecret({ seconds = 300, model = 'grok-voice-latest' } = {}) {
  const { xaiFetch } = await import('./xai.js');
  const r = await xaiFetch('/realtime/client_secrets', { body: { expires_after: { seconds }, model } });
  return r;
}
