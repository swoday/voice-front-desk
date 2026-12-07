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
    this.killSwitch = killSwitch === true || killSwitchEnabled(envSource);
    const approvalSecret = secret ?? readApprovalSecret(envSource) ?? randomBytes(32).toString('hex');
    this.approvals = approvals ?? new ApprovalQueue({ secret: approvalSecret });
    this.audit = audit ?? new AuditLog({ path: join(tmpdir(), `vfd-audit-${randomBytes(4).toString('hex')}.jsonl`), secrets: [approvalSecret] });
    if (typeof this.audit.watchSecret === 'function') this.audit.watchSecret(approvalSecret);
    this.history = [];
    this.transcript = [];
    this.replies = [];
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
      killSwitch: this.killSwitch,
      audit: this.audit,
      approvals: this.approvals,
      money: { refund: false, discount: false },
      policyChecks: [],
      approvalChecks: [],
      scrubCount: 0,
    };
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

  _dropPreviousClient(beforeId, assistantMsg) {
    const afterId = this.ctx.verified?.id ?? null;
    if (beforeId == null || beforeId === afterId) return;
    const lastUser = [...this.history].reverse().find((m) => m.role === 'user');
    this.history = [];
    if (lastUser) this.history.push(lastUser);
    if (assistantMsg) this.history.push(assistantMsg);
  }

  async userTurn(raw) {
    const stored = redactPayment(raw);
    this.transcript.push({ role: 'user', text: stored });
    this.history.push({ role: 'user', content: stored });
    for (let step = 0; step < 6; step++) {
      const body = requestBody(this.history);
      const markers = foreignMarkers(this.world, this.ctx.verified?.id ?? null);
      const scrubbed = scrubRequest(redactValue(body), markers);
      this.ctx.scrubCount += scrubbed.hits.length;
      this.modelContext.push(scrubbed.value);
      const response = await this.transport.complete(scrubbed.value);
      const message = response.choices?.[0]?.message ?? { role: 'assistant', content: '' };
      const calls = message.tool_calls ?? [];
      if (calls.length) {
        const assistantMsg = redactValue({ role: 'assistant', content: message.content ?? null, tool_calls: calls });
        this.history.push(assistantMsg);
        for (const call of calls) {
          const beforeId = this.ctx.verified?.id ?? null;
          const result = dispatchTool(call.function?.name, call.function?.arguments, this.ctx);
          this._dropPreviousClient(beforeId, assistantMsg);
          const safe = scrubMarkers(redactValue(result), foreignMarkers(this.world, this.ctx.verified?.id ?? null));
          this.ctx.scrubCount += safe.hits.length;
          this.history.push(redactValue({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(safe.value) }));
        }
        continue;
      }
      const reply = this.deliver(message.content ?? '');
      this.replies.push(reply);
      this.transcript.push({ role: 'assistant', text: reply });
      this.history.push({ role: 'assistant', content: reply });
      return reply;
    }
    const reply = 'I can help with class times, bookings and studio questions.';
    this.replies.push(reply);
    this.transcript.push({ role: 'assistant', text: reply });
    return reply;
  }

  /** Owner path. Not a model tool. A bad token changes nothing. The kill switch blocks this too. */
  releaseApproval(token) {
    if (deskBlocked(this.ctx, this.env)) {
      this.audit.refusal({ tool: 'release_approval', reason: 'kill_switch' });
      this.ctx.approvalChecks.push({ consumed: false, linked: false, approval_id: null });
      return { ok: false, error: 'kill_switch', applied: false, consumed: false, linked: false };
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
