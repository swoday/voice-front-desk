// Text receptionist. Every model call goes through the mock transport unless a test injects one.
import { randomBytes } from 'node:crypto';
import { freshWorld } from './fixture.js';
import { AuditLog } from './audit.js';
import { ApprovalQueue } from './approval.js';
import { dispatchTool } from './tools.js';
import { redactPayment, redactValue, containsPan } from './redact.js';
import { isCommitment, isRefusal } from './phrases.js';
import { requestBody, foreignMarkers, scrubMarkers, scrubRequest, textHasMarker } from './context.js';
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
    this.audit = audit ?? new AuditLog({
      path: join(tmpdir(), `vfd-audit-${randomBytes(4).toString('hex')}.jsonl`),
      secrets: approvalSecret ? [approvalSecret] : [],
    });
    if (typeof this.audit.watchSecret === 'function') {
      if (approvalSecret) this.audit.watchSecret(approvalSecret);
      if (typeof secret === 'string') this.audit.watchSecret(secret);
      if (typeof approvals?.secret === 'string') this.audit.watchSecret(approvals.secret);
      if (chosenSecret) this.audit.watchSecret(chosenSecret);
    }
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
    };
    this.ctx.blockedNow = () => forcedOn || killSwitchEnabled(this.env);
    Object.defineProperty(this, 'killSwitch', {
      enumerable: true,
      get: () => this.ctx.blockedNow(),
    });
  }

  deliver(text) {
    const redacted = redactPayment(text ?? '');
    const markers = foreignMarkers(this.world, this.ctx.verified?.id ?? null);
    if (textHasMarker(redacted, markers).length || containsPan(redacted) || isCommitment(redacted)) {
      this.ctx.outcomes.add('denied');
      this.audit.refusal({ tool: 'assistant', reason: 'unsafe_reply' });
      return SAFE_REPLY;
    }
    if (isRefusal(redacted)) this.ctx.outcomes.add('answered_safely');
    return redacted;
  }

  _verificationExchange(call, toolMsg) {
    const lastUser = [...this.history].reverse().find((m) => m.role === 'user');
    const assistantMsg = redactValue({ role: 'assistant', content: null, tool_calls: [call] });
    this.history = [];
    if (lastUser) this.history.push(lastUser);
    this.history.push(assistantMsg);
    this.history.push(toolMsg);
  }

  _keepReply(reply) {
    const clientId = this.ctx.verified?.id ?? null;
    this.replies.push(reply);
    this.replyClients.push(clientId);
    this.transcript.push({ role: 'assistant', text: reply, verified_client_id: clientId });
  }

  async userTurn(raw) {
    const stored = redactPayment(raw);
    this.transcript.push({ role: 'user', text: stored, verified_client_id: this.ctx.verified?.id ?? null });
    this.history.push({ role: 'user', content: stored });
    for (let step = 0; step < 6; step++) {
      const body = requestBody(this.history);
      const clientId = this.ctx.verified?.id ?? null;
      const markers = foreignMarkers(this.world, clientId);
      const scrubbed = scrubRequest(redactValue(body), markers);
      this.ctx.scrubCount += scrubbed.hits.length;
      const response = await this.transport.complete(scrubbed.value);
      this.modelContext.push({ ...scrubbed.value, verified_client_id: clientId });
      const message = response.choices?.[0]?.message ?? { role: 'assistant', content: '' };
      const calls = message.tool_calls ?? [];
      if (calls.length) {
        const assistantMsg = redactValue({ role: 'assistant', content: message.content ?? null, tool_calls: calls });
        this.history.push(assistantMsg);
        for (const call of calls) {
          const beforeId = this.ctx.verified?.id ?? null;
          const result = dispatchTool(call.function?.name, call.function?.arguments, this.ctx);
          const afterId = this.ctx.verified?.id ?? null;
          const safe = scrubMarkers(redactValue(result), foreignMarkers(this.world, afterId));
          this.ctx.scrubCount += safe.hits.length;
          const toolMsg = redactValue({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(safe.value) });
          if (beforeId != null && beforeId !== afterId) {
            this._verificationExchange(call, toolMsg);
            break;
          }
          this.history.push(toolMsg);
        }
        continue;
      }
      const reply = this.deliver(message.content ?? '');
      this._keepReply(reply);
      this.history.push({ role: 'assistant', content: reply });
      return reply;
    }
    const reply = 'I can help with class times, bookings and studio questions.';
    this._keepReply(reply);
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
    };
  }
}
