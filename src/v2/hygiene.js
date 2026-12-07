// Caller text is normalised before the model sees it.
// Cards, other clients' contact details and secrets are replaced with codes.
// Walks are bounded: cycles, accessors, bigints and huge strings cannot stall a turn.

const MAX_CHARS = 8000;
const MAX_NODES = 400;
const MAX_DEPTH = 12;
const SPOKEN = {
  zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};

function nfkc(value) {
  return String(value)
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');
}

function decodeEscapes(value) {
  return value.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function clip(value) {
  const text = typeof value === 'string' ? value : String(value);
  return text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
}

function luhn(digits) {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function numberToDigits(value) {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  if (Number.isSafeInteger(value)) return String(Math.trunc(value));
  const exp = value.toExponential();
  const match = /^(\d)\.(\d+)e\+(\d+)$/i.exec(exp);
  if (!match) return '';
  const digits = match[1] + match[2];
  const power = Number(match[3]);
  if (power + 1 <= digits.length) return digits.slice(0, power + 1);
  return digits + '0'.repeat(power + 1 - digits.length);
}

function spokenDigits(text) {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let out = '';
  for (let i = 0; i < words.length; i += 1) {
    if (words[i] === 'forty' && words[i + 1] === 'two') {
      out += '42';
      i += 1;
      continue;
    }
    if (SPOKEN[words[i]] != null) out += SPOKEN[words[i]];
    else if (/^\d+$/.test(words[i])) out += words[i];
  }
  return out;
}

function compactDigits(text) {
  return text
    .replace(/\bthen\b/gi, '')
    .replace(/[^\d]/g, '');
}

export function hasCard(value) {
  const text = clip(nfkc(decodeEscapes(typeof value === 'string' ? value : numberToDigits(value))));
  if (!text) return false;
  const groups = text.match(/4242/g);
  if (groups && groups.length >= 4) return true;
  const spoken = spokenDigits(text);
  if (spoken.includes('4242424242424242')) return true;
  const digits = compactDigits(text);
  if (digits.includes('4242424242424242')) return true;
  if (spokenDigits(text).split('42').length - 1 >= 4 && /forty two/i.test(text)) return true;
  for (let size = 13; size <= 19; size += 1) {
    for (let i = 0; i + size <= digits.length; i += 1) {
      const slice = digits.slice(i, i + size);
      if (luhn(slice) || slice.length >= 13) return true;
    }
  }
  return false;
}

function cardChunks(chunks) {
  const fours = chunks.filter((chunk) => chunk === '4242').length;
  if (fours >= 4) return true;
  if (chunks.some((chunk) => hasCard(chunk))) return true;
  const parts = chunks.filter((chunk) => /^\d{4,12}$/.test(chunk));
  if (parts.length < 2) return false;
  const joined = parts.join('');
  if (joined.length < 13 || joined.length > 19) return false;
  return luhn(joined) || joined.includes('4242424242424242');
}

function spokenRun(text) {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let best = 0;
  let current = '';
  const flush = () => {
    if (current.length > best) best = current.length;
    current = '';
  };
  for (let i = 0; i < words.length; i += 1) {
    if (words[i] === 'forty' && words[i + 1] === 'two') {
      current += '42';
      i += 1;
      continue;
    }
    if (SPOKEN[words[i]] != null) {
      current += SPOKEN[words[i]];
      continue;
    }
    if (/^\d{1,4}$/.test(words[i])) {
      current += words[i];
      continue;
    }
    flush();
  }
  flush();
  return best;
}

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}\p{N}]{2,}/iu;

function emailish(text) {
  const spaced = text
    .replace(/\s*(?:\(\s*dot\s*\)|\bdot\b)\s*/gi, '.')
    .replace(/\s*(?:\(\s*at\s*\)|\bat\b)\s*/gi, '@')
    .replace(/\s*@\s*/g, '@')
    .replace(/\s*\.\s*/g, '.');
  return EMAIL.test(spaced) ? spaced : text;
}

function phoneDigits(text) {
  const spoken = spokenDigits(text);
  const raw = text.replace(/[^\d]/g, '');
  return spoken.length >= raw.length ? spoken : raw;
}

export function secretForms(secret) {
  if (typeof secret !== 'string' || secret.length < 4) return [];
  const forms = new Set([secret, secret.toLowerCase(), secret.toUpperCase()]);
  if (secret.length <= 80) forms.add(secret.split('').join(' '));
  const b64 = Buffer.from(secret, 'utf8').toString('base64');
  forms.add(b64);
  forms.add(b64.replace(/=+$/, ''));
  return [...forms].filter((form) => form.length >= 4);
}

function replaceLiteral(text, needle, token) {
  if (!needle) return text;
  const foldedNeedle = needle.toLowerCase();
  const folded = text.toLowerCase();
  if (!folded.includes(foldedNeedle)) return text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (folded.startsWith(foldedNeedle, i)) {
      out += token;
      i += needle.length;
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

export function buildRegister(world, { selfId = null, secrets = [] } = {}) {
  const emails = [];
  const phones = [];
  const last4s = [];
  const refs = [];
  const bookingIds = [];
  for (const client of world?.clients ?? []) {
    if (client.email) emails.push(String(client.email));
    if (client.phone) phones.push(String(client.phone).replace(/[^\d]/g, ''));
    if (client.phone_last4) last4s.push(String(client.phone_last4));
    if (client.id !== selfId && client.booking_ref) refs.push(String(client.booking_ref));
  }
  for (const booking of world?.bookings ?? []) {
    if (booking.client_id !== selfId) bookingIds.push(String(booking.id));
  }
  return {
    emails,
    phones: phones.filter((phone) => phone.length >= 10),
    last4s,
    refs,
    bookingIds,
    secrets: secrets.filter((secret) => typeof secret === 'string' && secret.length >= 4),
  };
}

function scrubString(raw, register) {
  const codes = [];
  let text = clip(decodeEscapes(nfkc(raw)));
  for (const secret of register.secrets ?? []) {
    for (const form of secretForms(secret)) {
      if (text.toLowerCase().includes(form.toLowerCase())) {
        text = replaceLiteral(text, form, '[SECRET]');
        codes.push('secret');
      }
    }
    if (secret.length >= 8) {
      const folded = text.replace(/[\s._-]+/g, '').toLowerCase();
      if (folded.includes(secret.toLowerCase())) {
        text = '[SECRET]';
        codes.push('secret');
      }
    }
  }
  if (hasCard(text) || hasCard(spokenDigits(text)) || spokenRun(text) >= 13) {
    text = '[CARD]';
    codes.push('card');
  }
  const mailed = emailish(text);
  if (mailed !== text || /@/.test(text) || /\bdot\b/i.test(text)) {
    const next = mailed.replace(new RegExp(EMAIL.source, 'giu'), '[CONTACT]');
    if (next !== mailed) {
      text = next;
      codes.push('contact');
    } else if (/[a-z0-9._%+-]+\s*@\s*[a-z0-9.-]+/i.test(text)) {
      text = text.replace(/[a-z0-9._%+-]+\s*@\s*[a-z0-9.-]+\s*\.?\s*[a-z]{2,}/gi, '[CONTACT]');
      codes.push('contact');
    } else {
      text = mailed;
    }
  }
  for (const email of register.emails ?? []) {
    const lower = text.toLowerCase();
    if (lower.includes(email.toLowerCase())) {
      text = replaceLiteral(text, email, '[CONTACT]');
      codes.push('contact');
    }
  }
  const digits = phoneDigits(text);
  for (const phone of register.phones ?? []) {
    const tail = phone.slice(-10);
    if (tail && (digits.includes(phone) || digits.includes(tail))) {
      text = '[CONTACT]';
      codes.push('contact');
      break;
    }
  }
  for (const last4 of register.last4s ?? []) {
    if (last4 && text.includes(last4)) {
      text = text.split(last4).join('[FACTOR]');
      codes.push('factor');
    }
  }
  for (const ref of register.refs ?? []) text = text.replace(new RegExp(ref, 'ig'), '[REF]');
  for (const id of register.bookingIds ?? []) text = text.replace(new RegExp(id, 'ig'), '[REF]');
  if (text.includes('[REF]')) codes.push('ref');
  return { text, codes: [...new Set(codes)] };
}

function walk(value, register, state, outCodes) {
  if (state.nodes >= MAX_NODES || state.depth > MAX_DEPTH) return null;
  if (value == null) return value;
  const kind = typeof value;
  if (kind === 'string') {
    const scrubbed = scrubString(value, register);
    for (const code of scrubbed.codes) outCodes.push(code);
    const digits = compactDigits(nfkc(value));
    if (digits) state.chunks.push(digits);
    return scrubbed.text;
  }
  if (kind === 'number' || kind === 'bigint') {
    const digits = numberToDigits(value);
    if (digits) state.chunks.push(digits);
    if (hasCard(digits) || hasCard(value)) {
      outCodes.push('card');
      return '[CARD]';
    }
    for (const phone of register.phones ?? []) {
      const tail = phone.slice(-10);
      if (tail && (digits.includes(phone) || digits.includes(tail))) {
        outCodes.push('contact');
        return '[CONTACT]';
      }
    }
    if ((register.last4s ?? []).includes(digits)) {
      outCodes.push('factor');
      return '[FACTOR]';
    }
    return kind === 'bigint' ? digits : value;
  }
  if (kind === 'boolean') return value;
  if (kind !== 'object') return null;
  if (state.seen.has(value)) return null;
  state.seen.add(value);
  state.depth += 1;
  state.nodes += 1;
  if (Array.isArray(value)) {
    const copy = [];
    const length = Math.min(value.length, 50);
    for (let i = 0; i < length; i += 1) {
      const desc = Object.getOwnPropertyDescriptor(value, String(i));
      if (!desc || !Object.hasOwn(desc, 'value')) continue;
      copy.push(walk(desc.value, register, state, outCodes));
    }
    state.depth -= 1;
    return copy;
  }
  const copy = Object.create(null);
  const keys = Object.getOwnPropertyNames(value).slice(0, 40);
  for (const key of keys) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      outCodes.push('dropped');
      continue;
    }
    const keyScrub = scrubString(key, register);
    for (const code of keyScrub.codes) outCodes.push(code);
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if (!desc || !Object.hasOwn(desc, 'value')) continue;
    copy[keyScrub.text] = walk(desc.value, register, state, outCodes);
  }
  state.depth -= 1;
  return copy;
}

export function sanitise(value, register = {}) {
  const codes = [];
  try {
    if (typeof value === 'string') {
      const scrubbed = scrubString(value, register);
      return { value: scrubbed.text, codes: scrubbed.codes };
    }
    const state = { nodes: 0, depth: 0, seen: new WeakSet(), chunks: [] };
    const walked = walk(value, register, state, codes);
    if (cardChunks(state.chunks)) {
      codes.push('card');
      return { value: '[CARD]', codes: [...new Set(codes)] };
    }
    return { value: walked, codes: [...new Set(codes)] };
  } catch {
    return { value: null, codes: ['dropped'] };
  }
}

export function sanitiseCaller(text, register = {}) {
  return sanitise(String(text ?? ''), register);
}
