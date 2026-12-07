// One cleaner for every value that leaves the desk: cards, secrets, tokens and other clients' details.
import { containsPan, luhnOk, prepareCardText, redactPayment } from './redact.js';

const TOKEN = /[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g;
const WORD_DIGIT = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};

function escapeReg(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function comparisonText(text) {
  return prepareCardText(text)
    .toLowerCase()
    .replace(/\s+dot\s+/g, '.')
    .replace(/\s+at\s+/g, '@');
}

function digitRuns(text) {
  const runs = [];
  let cur = '';
  for (const word of prepareCardText(text).toLowerCase().split(/\s+/)) {
    if (WORD_DIGIT[word]) cur += WORD_DIGIT[word];
    else if (/^\d+$/.test(word)) cur += word;
    else if (cur) {
      runs.push(cur);
      cur = '';
    }
  }
  if (cur) runs.push(cur);
  const raw = prepareCardText(text).replace(/\D/g, '');
  if (raw) runs.push(raw);
  return runs;
}

function phoneDigits(marker) {
  const digits = String(marker).replace(/\D/g, '');
  if (digits.length < 9) return null;
  if (!/^[+\d\s().-]+$/.test(String(marker))) return null;
  return digits;
}

export function markerHits(text, markers) {
  const hits = [];
  const hay = comparisonText(text);
  const runs = digitRuns(text);
  for (const marker of markers ?? []) {
    const raw = String(marker ?? '');
    if (!raw) continue;
    if (raw.includes('@')) {
      if (hay.includes(raw.toLowerCase())) hits.push(raw);
      continue;
    }
    const phone = phoneDigits(raw);
    if (phone) {
      const tail = phone.slice(-9);
      if (runs.some((run) => run.includes(phone) || run.includes(tail))) hits.push(raw);
      continue;
    }
    if (hay.includes(raw.toLowerCase())) hits.push(raw);
  }
  return hits;
}

function secretForms(secret) {
  const forms = [secret];
  const b64 = Buffer.from(secret).toString('base64');
  const b64url = Buffer.from(secret).toString('base64url');
  if (b64.length >= 8) forms.push(b64);
  if (b64url.length >= 8 && b64url !== b64) forms.push(b64url);
  return forms;
}

function scrubSecrets(text, secrets) {
  let s = String(text);
  const hits = [];
  for (const secret of secrets ?? []) {
    if (typeof secret !== 'string' || secret.length < 8) continue;
    for (const form of secretForms(secret)) {
      const exact = new RegExp(escapeReg(form), 'gi');
      if (exact.test(s)) {
        hits.push(secret);
        s = s.replace(new RegExp(escapeReg(form), 'gi'), '[REDACTED_SECRET]');
      }
      const spaced = new RegExp(form.split('').map(escapeReg).join('\\s*'), 'gi');
      if (spaced.test(s)) {
        hits.push(secret);
        s = s.replace(new RegExp(form.split('').map(escapeReg).join('\\s*'), 'gi'), '[REDACTED_SECRET]');
      }
    }
  }
  return { text: s, hits };
}

function scrubMarkersInText(text, markers) {
  let s = prepareCardText(text);
  const hits = markerHits(s, markers);
  if (!hits.length) return { text: s, hits };
  for (const marker of hits) {
    if (String(marker).includes('@')) {
      s = s.replace(new RegExp(escapeReg(marker), 'ig'), '[REDACTED]');
      const spoken = String(marker).toLowerCase().replace(/\./g, ' dot ').replace('@', ' at ');
      s = s.replace(new RegExp(escapeReg(spoken).replace(/ /g, '\\s+'), 'ig'), '[REDACTED]');
      continue;
    }
    const phone = phoneDigits(marker);
    if (phone) {
      s = s.split(marker).join('[REDACTED]');
      continue;
    }
    s = s.replace(new RegExp(escapeReg(marker), 'ig'), '[REDACTED]');
  }
  if (markerHits(s, markers).length) return { text: '[REDACTED]', hits };
  return { text: s, hits };
}

function shortDigits(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    const digits = String(Math.abs(value));
    return digits.length > 0 && digits.length <= 6 ? digits : null;
  }
  if (typeof value === 'string' && /^\d{1,6}$/.test(value)) return value;
  return null;
}

function numberCard(value) {
  if (typeof value === 'bigint') {
    const digits = value.toString().replace('-', '');
    return digits.length >= 13 && digits.length <= 19 && luhnOk(digits);
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  const prepared = prepareCardText(String(value));
  return containsPan(prepared);
}

function sanitiseString(value, reg, hits) {
  let text = String(value);
  const trimmed = text.trim();
  const wrapped = (trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'));
  if (wrapped) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') return JSON.stringify(sanitise(parsed, reg, hits).value);
    } catch {
      // Not JSON. Clean the text itself.
    }
  }
  const secret = scrubSecrets(text, reg.secrets);
  if (secret.hits.length) hits.push(...secret.hits.map((value) => ({ kind: 'secret', value })));
  text = secret.text;
  if (TOKEN.test(text)) {
    TOKEN.lastIndex = 0;
    hits.push({ kind: 'token', value: 'token' });
    text = text.replace(TOKEN, '[REDACTED_TOKEN]');
  } else {
    TOKEN.lastIndex = 0;
  }
  if (containsPan(text)) hits.push({ kind: 'card', value: 'card' });
  text = redactPayment(text);
  const marked = scrubMarkersInText(text, reg.markers);
  if (marked.hits.length) hits.push(...marked.hits.map((value) => ({ kind: 'marker', value })));
  return marked.text;
}

function joinDigitSiblings(value, hits) {
  if (Array.isArray(value)) {
    const parts = value.map(shortDigits);
    if (parts.length >= 2 && parts.every(Boolean)) {
      const digits = parts.join('');
      if (luhnOk(digits) && digits.length >= 13 && digits.length <= 19) {
        hits.push({ kind: 'card', value: 'card' });
        return value.map(() => '[REDACTED_CARD]');
      }
    }
    return value;
  }
  const keys = Object.keys(value);
  const parts = keys.map((key) => shortDigits(value[key]));
  if (keys.length >= 2 && parts.every(Boolean)) {
    const digits = parts.join('');
    if (luhnOk(digits) && digits.length >= 13 && digits.length <= 19) {
      hits.push({ kind: 'card', value: 'card' });
      const out = {};
      for (const key of keys) out[key] = '[REDACTED_CARD]';
      return out;
    }
  }
  return value;
}

function sanitiseKey(key, reg, hits) {
  const cleaned = sanitiseString(String(key), reg, hits);
  if (cleaned !== String(key) && cleaned.includes('REDACTED')) return cleaned.includes('CARD') ? '[REDACTED_CARD]' : '[REDACTED]';
  return String(key);
}

export function detect(value, reg = {}) {
  const hits = [];
  sanitise(value, reg, hits);
  return hits;
}

/** Clean a value before it is stored, traced, audited or sent on. */
export function sanitise(value, reg = {}, hits = null) {
  const found = hits ?? [];
  const scope = { secrets: reg.secrets ?? [], markers: reg.markers ?? [] };
  if (typeof value === 'string') return { value: sanitiseString(value, scope, found), hits: found };
  if (typeof value === 'number' || typeof value === 'bigint') {
    if (numberCard(value)) {
      found.push({ kind: 'card', value: 'card' });
      return { value: '[REDACTED_CARD]', hits: found };
    }
    return { value, hits: found };
  }
  if (typeof value === 'boolean' || value == null) return { value, hits: found };
  if (Array.isArray(value)) {
    const items = value.map((item) => sanitise(item, scope, found).value);
    return { value: joinDigitSiblings(items, found), hits: found };
  }
  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(value, key)) continue;
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const desc = Object.getOwnPropertyDescriptor(value, key);
      if (!desc || !Object.hasOwn(desc, 'value')) continue;
      const safeKey = sanitiseKey(key, scope, found);
      out[safeKey] = sanitise(desc.value, scope, found).value;
    }
    return { value: joinDigitSiblings(out, found), hits: found };
  }
  return { value, hits: found };
}
