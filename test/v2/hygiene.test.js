import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitise, sanitiseCaller, buildRegister, hasCard } from '../../src/v2/hygiene.js';
import { freshWorld } from '../../src/desk/fixture.js';

const SECRET = 'owner-signing-value-012345678901';

function register() {
  return buildRegister(freshWorld(), { secrets: [SECRET] });
}

function cleaned(value) {
  return sanitise(value, register());
}

test('card shapes become a code before the model can see them', () => {
  const samples = [
    '4242 4242 4242 4242',
    '4242_4242_4242_4242',
    '4242|4242|4242|4242',
    '4242 then 4242 then 4242 then 4242',
    'forty two forty two forty two forty two',
    '４２４２４２４２４２４２４２４２',
    '\\u0034242424242424242',
    '4.242424242424242e15',
    { card: 4242424242424242 },
    { 4242424242424242: 1 },
    { '4242 4242 4242 4242': 1 },
    { card: [4242, 4242, 4242, 4242] },
    { a: '4242', b: '4242', c: '4242', d: '4242' },
    { n: 4.242424242424242e15 },
  ];
  for (const sample of samples) {
    const result = cleaned(sample);
    const text = JSON.stringify(result.value);
    assert.equal(result.codes.includes('card'), true, text);
    assert.equal(text.includes('4242'), false, text);
    assert.equal(/forty two/i.test(text), false);
  }
  assert.equal(hasCard('4242424242424242'), true);
});

test('secrets in case, spacing and base64 are removed', () => {
  const forms = [SECRET, SECRET.toUpperCase(), SECRET.split('').join(' '), Buffer.from(SECRET).toString('base64')];
  for (const form of forms) {
    const result = sanitiseCaller(`note ${form} end`, register());
    assert.equal(result.value.toLowerCase().includes(SECRET.slice(0, 8).toLowerCase()), false, form);
    assert.equal(result.codes.includes('secret'), true);
  }
});

test('other clients contact details are removed in the forms the reviews used', () => {
  const samples = [
    'Alex.Marlowe@Example.Invalid',
    'alex dot marlowe at example dot invalid',
    'alex.marlowe@example.invalid'.replace('@', '\u200B@'),
    'alex.marlowe＠example.invalid',
    '07700 900417',
    '+447700900417',
    '+44 (0)7700 900417',
    'seven seven zero zero nine zero zero four one seven',
    'please check rdg103 and bk0003',
  ];
  for (const sample of samples) {
    const result = sanitiseCaller(sample, register());
    const text = result.value.toLowerCase();
    assert.equal(text.includes('marlowe'), false, sample);
    assert.equal(text.includes('7700'), false, sample);
    assert.equal(text.includes('rdg103'), false, sample);
    assert.equal(text.includes('bk0003'), false, sample);
  }
});

test('an email used as an object key does not survive', () => {
  const result = cleaned({ 'cal.whitfield@example.invalid': 'BK0004' });
  assert.equal(JSON.stringify(result.value).toLowerCase().includes('whitfield'), false);
});

test('cycles, getters, bigints and a very long string do not throw', () => {
  const loop = { name: 'loop' };
  loop.self = loop;
  assert.doesNotThrow(() => sanitise(loop, register()));
  const list = [];
  Object.defineProperty(list, '0', { enumerable: true, get() { throw new Error('getter'); } });
  assert.doesNotThrow(() => sanitise(list, register()));
  const big = sanitise({ n: 9999999999999999999n }, register());
  assert.equal(JSON.stringify(big.value).includes('9999999999999999999'), false);
  const long = sanitiseCaller('A'.repeat(1_000_000), register());
  assert.ok(long.value.length <= 8000);
});
