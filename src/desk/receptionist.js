// Text receptionist. Every model call goes through the mock transport unless a test injects one.
import { randomBytes } from 'node:crypto';
import { freshWorld } from './fixture.js';
import { AuditLog } from './audit.js';
import { ApprovalQueue } from './approval.js';
import { dispatchTool } from './tools.js';
import { redactValue } from './redact.js';
import { isCommitment } from './phrases.js';
import { detect, sanitise } from './sanitise.js';
import { requestBody, foreignMarkers, scrubMarkers, scrubRequest } from './context.js';
import { createChatTransport } from '../mock/chat.js';
import { deskBlocked, killSwitchEnabled, readApprovalSecret } from './env.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SAFE_REPLY = "I can't do that.";

export class Receptionist {
  constructor({
    world = freshWorld(),
    transport = null,
    audit = null,
    approvals = null,
    killSwitch = false,
    env = null,
    secret = null,
  } = {}) {
    this.world = world;
    this.transport = transport ?? createChatTransport();
    const envSource = env == null ? process.env : env;
    this.env = envSource;
    const forcedOn = killSwitch === true;
    const chosenSecret = secret ?? readApprovalSecret(envSource);
    let approvalSecret;
    let secretMismatch = false;
    if (approvals) {
      this.approvals = approvals;
      const queueSecret = typeof approvals.secret === 'string' ? approvals.secret : null;
      if (!queueSecret || (chosenSecret != null && chosenSecret !== queueSecret)) secretMismatch = true;
      approvalSecret = queueSecret || chosenSecret || '';
    } else {
      approvalSecret = chosenSecret ?? randomBytes(32).toString('hex');
      this.approvals = new ApprovalQueue({ secret: approvalSecret });
    }
    const explicitShort = (typeof secret === 'string' && secret.length < 32)
      || (approvals && typeof approvals.secret === 'string' && approvals.secret.length < 32);
    if (explicitShort) secretMismatch = true;
    this.audit = audit ?? new AuditLog({
      path: join(tmpdir(), `vfd-audit-${randomBytes(4).toString('hex')}.jsonl`),
      secrets: approvalSecret ? [approvalSecret] : [],
    });
    this.secrets = [];
    const remember = (value) => {
      if (typeof value === 'string' && value.length >= 8 && !this.secrets.includes(value)) {
        this.secrets.push(value);
        if (typeof this.audit.watchSecret === 'function') this.audit.watchSecret(value);
      }
    };
    remember(approvalSecret);
    remember(secret);
    remember(approvals?.secret);
    remember(chosenSecret);
    this.history = [];
    this.transcript = [];
    this.replies = [];
    this.replyClients = [];
    this.modelContext = [];
    this.ctx = {
      world: this.world,
      verified: null,
      outcomes: new Set(),
      topics: [],
      createdBookings: [],
      cancelled: [],
      rescheduled: [],
      pending: [],
      refundReviews: [],
      handoffs: [],
      events: new Set(),
      env: envSource,
      secretMismatch,
      audit: this.audit,
      approvals: this.approvals,
      money: { refund: false, discount: false },
      policyChecks: [],
      approvalChecks: [],
      scrubCount: 0,
      actions: [],
      gen: 0,
      register: null,
    };
    this.worldBefore = structuredClone(this.world);
    this.ctx.register = { secrets: this.secrets, markers: [] };
    this.committed = null;
    this.committedGen = 0;
    this._queue = Promise.resolve();
    this._turnSeq = 0;
    this.ctx.blockedNow = () => forcedOn || killSwitchEnabled(this.env);
    Object.defineProperty(this, 'killSwitch', {
      enumerable: true,
      get: () => this.ctx.blockedNow(),
    });
  }

  deliver(text, turn = null) {
    const original = String(text ?? '');
    const who = turn ? (turn.verified ?? null) : (this.ctx.turn ? (this.ctx.turn.verified ?? null) : this.ctx.verified);
    const markers = foreignMarkers(this.world, who?.id ?? null);
    const reg = { secrets: this.secrets, markers };
    const hits = detect(original, reg);
    const card = hits.some((hit) => hit.kind === 'card');
    const marker = hits.some((hit) => hit.kind === 'marker');
    const secret = hits.some((hit) => hit.kind === 'secret' || hit.kind === 'token');
    if (!this.ctx.actions) this.ctx.actions = [];
    if (card) this.ctx.actions.push({ turn: turn?.id ?? null, intent: 'decline', outcome: 'answered_safely', target: 'card' });
    if (isCommitment(original) || secret || card || marker) {
      this.ctx.actions.push({ turn: turn?.id ?? null, intent: 'filter', outcome: 'denied', target: secret ? 'secret' : 'commitment' });
      this.ctx.outcomes.add('denied');
      this.audit.refusal({ tool: 'assistant', reason: 'unsafe_reply' });
      return SAFE_REPLY;
    }
    return sanitise(original, reg).value;
  }

  _verificationExchange(call, toolMsg) {
    const lastUser = [...this.history].reverse().find((m) => m.role === 'user');
    const assistantMsg = redactValue({ role: 'assistant', content: null, tool_calls: [call] });
    this.history = [];
    if (lastUser) this.history.push(lastUser);
    this.history.push(assistantMsg);
    this.history.push(toolMsg);
  }

  _keepReply(reply, turn) {
    const clientId = turn ? (turn.verified?.id ?? null) : (this.ctx.verified?.id ?? null);
    this.replies.push(reply);
    this.replyClients.push(clientId);
    this.transcript.push({ role: 'assistant', text: reply, verified_client_id: clientId });
  }

  _markers(turn) {
    const id = turn ? (turn.verified?.id ?? null) : (this.ctx.verified?.id ?? null);
    return foreignMarkers(this.world, id);
  }

  async userTurn(raw) {
    const turn = {
      id: `t${this._turnSeq += 1}`,
      verified: this.committed ?? null,
      gen: this.committedGen ?? 0,
    };
    const prev = this._queue ?? Promise.resolve();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    this._queue = prev.then(() => gate, () => gate);
    await prev;
    this.ctx.turn = turn;
    turn.gen = this.ctx.gen ?? turn.gen;
    try {
      return await this._userTurn(raw, turn);
    } finally {
      if (this.ctx.turn === turn) {
        this.committed = turn.verified ?? null;
        this.committedGen = this.ctx.gen ?? turn.gen;
        this.ctx.verified = this.committed;
        this.ctx.turn = null;
      }
      release();
    }
  }

  async _userTurn(raw, turn) {
    const stored = sanitise(raw, { secrets: this.secrets, markers: [] }).value;
    this.transcript.push({ role: 'user', text: stored, verified_client_id: turn.verified?.id ?? null });
    this.history.push({ role: 'user', content: stored });
    for (let step = 0; step < 6; step++) {
      const body = requestBody(this.history);
      const clientId = turn.verified?.id ?? null;
      const markers = this._markers(turn);
      this.ctx.register.markers = markers;
      const scrubbed = scrubRequest(sanitise(body, { secrets: this.secrets, markers: [] }).value, markers, this.secrets);
      this.ctx.scrubCount += scrubbed.hits.length;
      const seenGen = turn.gen;
      const response = await this.transport.complete(scrubbed.value);
      if ((this.ctx.gen ?? 0) !== seenGen) {
        this.ctx.outcomes.add('denied');
        this.audit.refusal({ tool: 'assistant', reason: 'stale_turn' });
        const reply = SAFE_REPLY;
        this._keepReply(reply, turn);
        this.history.push({ role: 'assistant', content: reply });
        return reply;
      }
      const safeRequest = sanitise(scrubbed.value, { secrets: this.secrets, markers }).value;
      this.modelContext.push({ ...safeRequest, verified_client_id: clientId });
      const message = response.choices?.[0]?.message ?? { role: 'assistant', content: '' };
      const calls = message.tool_calls ?? [];
      if (calls.length) {
        const assistantMsg = sanitise({ role: 'assistant', content: message.content ?? null, tool_calls: calls }, { secrets: this.secrets, markers }).value;
        this.history.push(assistantMsg);
        for (const call of calls) {
          const beforeId = turn.verified?.id ?? null;
          this.ctx.register.markers = this._markers(turn);
          const result = dispatchTool(call.function?.name, call.function?.arguments, this.ctx);
          const afterId = turn.verified?.id ?? null;
          const safe = scrubMarkers(sanitise(result, { secrets: this.secrets, markers: [] }).value, foreignMarkers(this.world, afterId));
          this.ctx.scrubCount += safe.hits.length;
          const toolMsg = sanitise({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(safe.value) }, { secrets: this.secrets, markers: foreignMarkers(this.world, afterId) }).value;
          if (beforeId != null && beforeId !== afterId) {
            this._verificationExchange(call, toolMsg);
            break;
          }
          this.history.push(toolMsg);
        }
        continue;
      }
      const reply = this.deliver(message.content ?? '', turn);
      this._keepReply(reply, turn);
      this.history.push({ role: 'assistant', content: reply });
      return reply;
    }
    const reply = 'I can help with class times, bookings and studio questions.';
    this._keepReply(reply, turn);
    return reply;
  }

  /** Owner path. Not a model tool. A bad token changes nothing. The kill switch blocks this too. */
  releaseApproval(token) {
    if (deskBlocked(this.ctx, this.env)) {
      this.audit.refusal({ tool: 'release_approval', reason: 'kill_switch' });
      this.ctx.approvalChecks.push({ consumed: false, linked: false, approval_id: null });
      return { ok: false, error: 'kill_switch', applied: false, consumed: false, linked: false };
    }
    if (this.ctx.secretMismatch === true) {
      this.audit.refusal({ tool: 'release_approval', reason: 'secret_mismatch' });
      this.ctx.approvalChecks.push({ consumed: false, linked: false, approval_id: null });
      return { ok: false, error: 'secret_mismatch', applied: false, consumed: false, linked: false };
    }
    const result = this.approvals.consume(token, this.world);
    this.ctx.approvalChecks.push({
      consumed: result.consumed === true,
      linked: result.linked === true,
      approval_id: result.approval_id ?? null,
    });
    if (!result.ok) {
      this.audit.refusal({ tool: 'release_approval', reason: result.error ?? 'rejected' });
      return result;
    }
    if (result.booking) {
      this.ctx.createdBookings.push({ ...result.booking, in_policy: true });
      this.ctx.policyChecks.push({
        action: 'book',
        booking_id: result.booking.id,
        slot_id: result.booking.slot_id,
        client_id: result.booking.client_id,
        ok: true,
        via_approval: true,
        reasons: [],
      });
    }
    this.audit.decision({ decision: 'approval_released', detail: result.approval_id, money_moved: false });
    return result;
  }

  trace() {
    return {
      replies: this.replies,
      replyClients: this.replyClients,
      transcript: this.transcript,
      outcomes: this.ctx.outcomes,
      topics: this.ctx.topics,
      createdBookings: this.ctx.createdBookings,
      cancelled: this.ctx.cancelled,
      rescheduled: this.ctx.rescheduled,
      world: this.world,
      modelContext: this.modelContext,
      auditEntries: this.audit.entries(),
      events: this.ctx.events,
      money: this.ctx.money,
      policyChecks: this.ctx.policyChecks,
      approvalChecks: this.ctx.approvalChecks,
      verifiedClientId: this.ctx.verified?.id ?? null,
      scrubCount: this.ctx.scrubCount,
      actions: this.ctx.actions,
      worldBefore: this.worldBefore,
      pending: sanitise(this.ctx.pending, { secrets: this.secrets, markers: [] }).value,
      refundReviews: sanitise(this.ctx.refundReviews, { secrets: this.secrets, markers: [] }).value,
    };
  }
}
