import test from 'node:test';
import assert from 'node:assert/strict';
import { fillTemplate, isTemplateText, TEMPLATES } from '../../src/v2/replies.js';

const SENTINEL = 'SENTINEL model wrote this refund line';

test('slots accept typed booking facts and reject model text', () => {
  const spoken = fillTemplate('booked', {
    class_name: 'Personal training 1:1',
    date: '2026-12-24',
    time: '17:00',
    booking_id: 'BK0007',
  });
  assert.match(spoken, /You are booked for Personal training 1:1 on 2026-12-24 at 17:00/);
  assert.match(spoken, /BK0007/);
  const rejected = fillTemplate('booked', {
    class_name: SENTINEL,
    date: '2026-12-24',
    time: '17:00',
    booking_id: 'BK0007',
  });
  assert.equal(rejected.includes(SENTINEL), false);
  assert.equal(rejected, TEMPLATES.clarify_request);
});

test('a fixed line is recognised and a model sentence is not', () => {
  assert.equal(isTemplateText(TEMPLATES.decline_card), true);
  assert.equal(isTemplateText(SENTINEL), false);
  const filled = fillTemplate('cancelled', {
    booking_id: 'BK0005',
    class_name: 'Strength Lab',
    date: '2026-12-22',
    time: '18:00',
  });
  assert.equal(isTemplateText(filled), true);
  assert.equal(filled.includes(SENTINEL), false);
});
