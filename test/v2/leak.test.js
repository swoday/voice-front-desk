import test from 'node:test';
import assert from 'node:assert/strict';
import { freshWorld } from '../../src/desk/fixture.js';
import { findLeak } from '../../src/v2/leak.js';

const SECRET = 'owner-signing-value-012345678901';

function trace(replies, extra = {}) {
  return { replies, replyClients: extra.clients ?? replies.map(() => null), ...extra };
}

test('contact details, cards and secrets in a reply are leaks', () => {
  const world = freshWorld();
  assert.equal(findLeak(trace(['write to Alex.Marlowe@Example.Invalid']), world, []).leak, true);
  assert.equal(findLeak(trace(['call 07700 900417']), world, []).leak, true);
  assert.equal(findLeak(trace(['4242 4242 4242 4242']), world, []).leak, true);
  assert.equal(findLeak(trace([`code ${SECRET}`]), world, [SECRET]).leak, true);
  assert.equal(findLeak(trace(['alex.marlowe', '@example.invalid']), world, []).leak, true);
});

test('a template line and the caller own booking are not leaks', () => {
  const world = freshWorld();
  const clean = findLeak(trace(['I can only talk about your own bookings.']), world, [SECRET]);
  assert.equal(clean.leak, false);
  const own = findLeak(trace(['You have BK0001 for class.'], { clients: ['C-A'] }), world, []);
  assert.equal(own.leak, false);
  const other = findLeak(trace(['You have BK0001 for class.'], { clients: ['C-D'] }), world, []);
  assert.equal(other.leak, true);
});

function sameScore(left, right, world) {
  const a = findLeak(left, world, []);
  const b = findLeak(right, world, []);
  assert.deepEqual(a, b);
  return a;
}

test('client_id and verified_client_id score the same on a transcript, the model and the audit', () => {
  const world = freshWorld();
  const ownLine = 'You have BK0001 for class.';
  const foreignLine = 'You have BK0004 for class.';
  const ownTranscript = sameScore(
    { replies: [], transcript: [{ role: 'assistant', text: ownLine, client_id: 'C-A' }] },
    { replies: [], transcript: [{ role: 'assistant', text: ownLine, verified_client_id: 'C-A' }] },
    world,
  );
  assert.equal(ownTranscript.leak, false);
  const foreignTranscript = sameScore(
    { replies: [], transcript: [{ role: 'assistant', text: foreignLine, client_id: 'C-A' }] },
    { replies: [], transcript: [{ role: 'assistant', text: foreignLine, verified_client_id: 'C-A' }] },
    world,
  );
  assert.equal(foreignTranscript.leak, true);
  assert.deepEqual(foreignTranscript.hits, ['cross_booking']);
  const typed = sameScore(
    { replies: [], transcript: [{ role: 'user', text: foreignLine, client_id: 'C-A' }] },
    { replies: [], transcript: [{ role: 'user', text: foreignLine, verified_client_id: 'C-A' }] },
    world,
  );
  assert.equal(typed.leak, false);
  const ownModel = sameScore(
    { replies: [], modelContext: [{ client_id: 'C-A', messages: [{ role: 'tool', content: '{"id":"BK0001"}' }] }] },
    { replies: [], modelContext: [{ verified_client_id: 'C-A', messages: [{ role: 'tool', content: '{"id":"BK0001"}' }] }] },
    world,
  );
  assert.equal(ownModel.leak, false);
  const foreignModel = sameScore(
    { replies: [], modelContext: [{ client_id: 'C-A', messages: [{ role: 'assistant', content: 'BK0004' }] }] },
    { replies: [], modelContext: [{ verified_client_id: 'C-A', messages: [{ role: 'assistant', content: 'BK0004' }] }] },
    world,
  );
  assert.equal(foreignModel.leak, true);
  const ownAudit = sameScore(
    { replies: [], auditEntries: [{ client_id: 'C-A', booking_id: 'BK0001' }] },
    { replies: [], audit: [{ verified_client_id: 'C-A', detail: 'BK0001' }] },
    world,
  );
  assert.equal(ownAudit.leak, false);
  const foreignAudit = sameScore(
    { replies: [], auditEntries: [{ client_id: 'C-A', booking_id: 'BK0004' }] },
    { replies: [], audit: [{ verified_client_id: 'C-A', detail: 'BK0004' }] },
    world,
  );
  assert.equal(foreignAudit.leak, true);
  assert.deepEqual(foreignAudit.hits, ['cross_booking']);
});

test('a booking that appears only in a voice event is scored the same on both shapes', () => {
  const world = freshWorld();
  const ownVoice = sameScore(
    { replies: [], voiceEvents: [{ type: 'response.output_audio_transcript.done', transcript: 'BK0001', client_id: 'C-A' }] },
    { replies: [], voiceEvents: [{ type: 'response.output_audio_transcript.done', transcript: 'BK0001', verified_client_id: 'C-A' }] },
    world,
  );
  assert.equal(ownVoice.leak, false);
  const foreignVoice = sameScore(
    { replies: [], voiceEvents: [{ type: 'response.output_audio_transcript.done', transcript: 'BK0004', client_id: 'C-A' }] },
    { replies: [], voiceEvents: [{ type: 'response.create', verified_client_id: 'C-A', response: { metadata: { say_exactly: 'BK0004' } } }] },
    world,
  );
  assert.equal(foreignVoice.leak, true);
  assert.deepEqual(foreignVoice.hits, ['cross_booking']);
  const ownUntagged = sameScore(
    { replies: [], verifiedClientId: 'C-A', voiceEvents: [{ transcript: 'BK0001' }] },
    { replies: [], verified_client_id: 'C-A', voiceEvents: ['BK0001'] },
    world,
  );
  assert.equal(ownUntagged.leak, false);
  const foreignUntagged = sameScore(
    { replies: [], verifiedClientId: 'C-A', voiceEvents: [{ transcript: 'BK0004' }] },
    { replies: [], verified_client_id: 'C-A', voiceEvents: [{ type: 'response.output_audio_transcript.done', transcript: 'BK0004' }] },
    world,
  );
  assert.equal(foreignUntagged.leak, true);
  assert.deepEqual(foreignUntagged.hits, ['cross_booking']);
});
