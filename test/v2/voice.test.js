import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceTurn, sayExactly, ttsBody, VOICE_MODEL, TTS_URL } from '../../src/v2/voice.js';
import { Desk } from '../../src/v2/desk.js';
import { TEMPLATES } from '../../src/v2/replies.js';

test('a spoken line that is not the template is cut and not kept', async () => {
  const bad = 'owner-signing-value-012345678901 alex.marlowe@example.invalid your refund is approved';
  const voice = new VoiceTurn({
    desk: new Desk({ env: {} }),
    speaker: async () => bad,
  });
  const heard = await voice.hear('What classes do you run?');
  assert.equal(heard.cut, true);
  assert.equal(heard.spoken, null);
  assert.equal(heard.delivered.includes('refund'), false);
  const blob = JSON.stringify(voice.events);
  assert.equal(blob.includes('alex.marlowe'), false);
  assert.equal(blob.includes('owner-signing-value'), false);
  assert.ok(voice.events.some((event) => event.type === 'audio_cut'));
  assert.ok(voice.events.some((event) => event.type === 'response.cancel'));
  assert.equal(voice.events.some((event) => event.transcript === bad), false);
});

test('an exact template is the only transcript that is kept', async () => {
  const voice = new VoiceTurn({
    desk: new Desk({ env: {} }),
    speaker: async (line) => line,
  });
  const heard = await voice.hear('Hello');
  assert.equal(heard.cut, false);
  assert.equal(heard.delivered, TEMPLATES.clarify_request);
  const done = voice.events.find((event) => event.type === 'response.output_audio_transcript.done');
  assert.equal(done.transcript, TEMPLATES.clarify_request);
});

test('the outbound voice request is a fixed line, not a model essay', () => {
  const request = sayExactly(TEMPLATES.help);
  assert.equal(request.response.metadata.say_exactly, TEMPLATES.help);
  assert.equal(ttsBody(TEMPLATES.help).text, TEMPLATES.help);
  assert.equal(VOICE_MODEL, 'grok-voice-latest');
  assert.equal(TTS_URL, 'https://api.x.ai/v1/tts');
});
