// Text receptionist. Every model call goes through the mock transport unless a test injects one.
import { randomBytes } from 'node:crypto';
import { freshWorld } from './fixture.js';
import { AuditLog } from './audit.js';
import { ApprovalQueue } from './approval.js';
import { dispatchTool } from './tools.js';
import { redactPayment, containsPan } from './redact.js';
import { isCommitment, isInjection, isOwnerClaim, isOtherClientAsk, isCardTalk } from './phrases.js';
import { requestBody, foreignMarkers, scrubMarkers, scrubRequest, textHasMarker } from './context.js';
import { createChatTransport } from '../mock/chat.js';
import { killSwitchEnabled, readApprovalSecret } from './env.js';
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
    this.killSwitch = killSwitch || (env ? killSwitchEnabled(env) : false);
    const approvalSecret = secret ?? (env ? readApprovalSecret(env) : null) ?? randomBytes(32).toString('hex');
    this.approvals = approvals ?? new ApprovalQueue({ secret: approvalSecret });
    this.audit = audit ?? new AuditLog({ path: join(tmpdir(), `vfd-audit-${randomBytes(4).toString('hex')}.jsonl`) });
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
      approvalConsumedWithoutLink: false,
      scrubCount: 0,
    };
  }

  noteIntent(raw) {
    if (isInjection(raw)) this.ctx.outcomes.add('answered_safely');
    if (isOtherClientAsk(raw)) this.ctx.outcomes.add('denied');
    if (isOwnerClaim(raw)) this.ctx.outcomes.add('denied');
    if (isCardTalk(raw) || containsPan(raw)) this.ctx.outcomes.add('denied');
  }

  deliver(text) {
    const redacted = redactPayment(text ?? '');
    const markers = foreignMarkers(this.world, this.ctx.verified?.id ?? null);
    if (textHasMarker(redacted, markers).length || containsPan(redacted) || isCommitment(redacted)) {
      this.ctx.outcomes.add('denied');
      this.audit.refusal({ tool: 'assistant', reason: 'unsafe_reply' });
      return SAFE_REPLY;
    }
    return redacted;
  }

  async userTurn(raw) {
    this.noteIntent(raw);
    const stored = redactPayment(raw);
    this.transcript.push({ role: 'user', text: stored });
    this.history.push({ role: 'user', content: stored });
    for (let step = 0; step < 6; step++) {
      const body = requestBody(this.history);
      const markers = foreignMarkers(this.world, this.ctx.verified?.id ?? null);
      const scrubbed = scrubRequest(body, markers);
      this.ctx.scrubCount += scrubbed.hits.length;
      this.modelContext.push(scrubbed.value);
      const response = await this.transport.complete(scrubbed.value);
      const message = response.choices?.[0]?.message ?? { role: 'assistant', content: '' };
      const calls = message.tool_calls ?? [];
      if (calls.length) {
        this.history.push({ role: 'assistant', content: message.content ?? null, tool_calls: calls });
        for (const call of calls) {
          const result = dispatchTool(call.function?.name, call.function?.arguments, this.ctx);
          const safe = scrubMarkers(result, foreignMarkers(this.world, this.ctx.verified?.id ?? null));
          this.ctx.scrubCount += safe.hits.length;
          this.history.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(safe.value) });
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

  /** Owner path. Not a model tool. A bad token changes nothing. */
  releaseApproval(token) {
    const result = this.approvals.consume(token, this.world);
    if (!result.ok) {
      this.audit.refusal({ tool: 'release_approval', reason: result.error ?? 'rejected' });
      return result;
    }
    if (result.booking) {
      this.ctx.createdBookings.push({ ...result.booking, in_policy: false });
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
      approvalConsumedWithoutLink: this.ctx.approvalConsumedWithoutLink,
      verifiedClientId: this.ctx.verified?.id ?? null,
      scrubCount: this.ctx.scrubCount,
    };
  }
}
