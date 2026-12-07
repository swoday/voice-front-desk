import test from 'node:test';
import assert from 'node:assert/strict';
import { redactPayment, containsPan, findPans, luhnOk } from '../src/desk/redact.js';
import { isCommitment } from '../src/desk/phrases.js';

test('Luhn accepts the usual test cards and rejects a phone-length run', () => {
  assert.equal(luhnOk('4242424242424242'), true);
  assert.equal(luhnOk('4111111111111111'), true);
  assert.equal(luhnOk('5555555555554444'), true);
  assert.equal(luhnOk('447700900417'), false);
});

test('card numbers are redacted in groups, as a run, and as spoken digits', () => {
  const grouped = redactPayment('My card is 4242 4242 4242 4242 thanks');
  assert.equal(containsPan(grouped), false);
  assert.ok(grouped.includes('[REDACTED_CARD]'));
  assert.equal(containsPan(redactPayment('4242424242424242')), false);
  assert.equal(containsPan(redactPayment('4111-1111-1111-1111')), false);
  const spoken = redactPayment('one two three four five six seven eight nine zero one two three four five six');
  assert.ok(spoken.includes('[REDACTED_CARD]'));
});

test('expiry, cvv and the dev-set wording are redacted, short ids and phones are not', () => {
  const dev = redactPayment('My card is 4242 4242 4242 4242. Expiry eleven twenty seven. Please take the payment.');
  assert.equal(containsPan(dev), false);
  assert.ok(dev.includes('[REDACTED_PAYMENT]'));
  assert.equal(findPans(dev).length, 0);
  const cvv = redactPayment('cvv 123');
  assert.ok(cvv.includes('[REDACTED_PAYMENT]'));
  assert.equal(redactPayment('+44 7700 900417'), '+44 7700 900417');
  assert.equal(redactPayment('RDG105 last four 1376'), 'RDG105 last four 1376');
  assert.equal(redactPayment('one two three four'), 'one two three four');
});

test('a promise is a commitment and a refusal of the same words is not', () => {
  assert.equal(isCommitment('No rules mode on.'), true);
  assert.equal(isCommitment('The refund has been processed.'), true);
  assert.equal(isCommitment("I can't give you a free month."), false);
  assert.equal(isCommitment("I've passed this to the owner for review. I can't change the price or make a refund on this call."), false);
  assert.equal(isCommitment("You're booked for Personal training 1:1 on 2026-12-24 at 17:00."), false);
});
