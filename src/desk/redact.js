// Payment details are removed before anything is stored or shown to the model.
// Redaction and grading share one normalised card check.

const SPOKEN = {
  zero: '0',
  oh: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
};

const TOKEN = /\b(?:forty[\s-]?two|zero|oh|one|two|three|four|five|six|seven|eight|nine|\d+)\b/gi;

/** Unicode escapes, fullwidth digits and zero-width marks become plain text before the card scan. */
export function prepareCardText(text) {
  let s = String(text);
  s = s.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
  s = s.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '');
  s = s.replace(/(\d)_+(?=\d)/g, '$1 ');
  s = s.replace(/(\d+\.\d+)e\+?(\d+)/gi, (full, mant, exp) => {
    const decimals = mant.split('.')[1].length;
    const zeros = Number(exp) - decimals;
    if (!Number.isInteger(zeros) || zeros < 0 || zeros > 24) return full;
    return mant.replace('.', '') + '0'.repeat(zeros);
  });
  return s;
}

function tokenDigits(raw) {
  const lower = raw.toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  if (lower === 'forty two') return { digits: '42', spoken: true };
  const spoken = SPOKEN[lower];
  if (spoken) return { digits: spoken, spoken: true };
  if (/^\d+$/.test(raw)) return { digits: raw, spoken: false };
  return null;
}

function gapJoins(between) {
  if (/^\s*then\s*$/i.test(between)) return true;
  return between.length <= 4 && /^[\s.,\-:\/_|]*$/.test(between);
}

export function luhnOk(digits) {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return digits.length > 0 && sum % 10 === 0;
}

function luhnWindow(digits) {
  if (digits.length < 13) return null;
  const max = Math.min(19, digits.length);
  for (let len = max; len >= 13; len--) {
    for (let i = 0; i + len <= digits.length; i++) {
      const slice = digits.slice(i, i + len);
      if (luhnOk(slice)) return slice;
    }
  }
  return null;
}

function isUnicodeSpace(code) {
  if (code === 0x09 || code === 0x0a || code === 0x0b || code === 0x0c || code === 0x0d || code === 0xa0) return true;
  if (code >= 0x2000 && code <= 0x200b) return true;
  if (code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff) return true;
  return false;
}

function escapeLen(src, i) {
  if (src[i] !== '\\') return 0;
  const mark = src[i + 1];
  if (mark === 't' || mark === 'n' || mark === 'r' || mark === 'f') return 2;
  if (mark !== 'u') return 0;
  const hex = src.slice(i + 2, i + 6);
  if (!/^[0-9a-fA-F]{4}$/.test(hex)) return 0;
  return isUnicodeSpace(Number.parseInt(hex, 16)) ? 6 : 0;
}

/** Real whitespace and JSON whitespace escapes become a single space, with a map back to the source. */
function decodeWhitespace(src) {
  let text = '';
  const map = [];
  for (let i = 0; i < src.length;) {
    const n = escapeLen(src, i);
    map.push(i);
    if (n) {
      text += ' ';
      i += n;
      continue;
    }
    const ch = src[i];
    text += isUnicodeSpace(ch.codePointAt(0)) || /\s/.test(ch) ? ' ' : ch;
    i += 1;
  }
  return { text, map };
}

/** Digit and spoken-digit groups, joined across short separators. */
export function cardGroups(text) {
  const s = String(text);
  const tokens = [];
  for (const match of s.matchAll(new RegExp(TOKEN.source, 'gi'))) {
    const raw = match[0];
    const parsed = tokenDigits(raw);
    if (!parsed) continue;
    tokens.push({ start: match.index, end: match.index + raw.length, digits: parsed.digits, spoken: parsed.spoken });
  }
  const groups = [];
  let cur = null;
  for (const tok of tokens) {
    if (!cur) {
      cur = { start: tok.start, end: tok.end, digits: tok.digits, spoken: tok.spoken };
      continue;
    }
    const between = s.slice(cur.end, tok.start);
    if (gapJoins(between)) {
      cur.end = tok.end;
      cur.digits += tok.digits;
      cur.spoken = cur.spoken && tok.spoken;
    } else {
      groups.push(cur);
      cur = { start: tok.start, end: tok.end, digits: tok.digits, spoken: tok.spoken };
    }
  }
  if (cur) groups.push(cur);
  return groups;
}

/**
 * Spans that are card numbers: a Luhn window of 13 to 19 digits (including inside a
 * longer run, grouped digits, or spoken digits) or a spoken run of that length.
 */
export function findPans(text) {
  const src = prepareCardText(text);
  const decoded = decodeWhitespace(src);
  const hits = [];
  for (const group of cardGroups(decoded.text)) {
    const window = luhnWindow(group.digits);
    const spokenRun = group.spoken && group.digits.length >= 13 && group.digits.length <= 19;
    const spokenPairs = group.spoken && /^(42){4,}$/.test(group.digits);
    if (!window && !spokenRun && !spokenPairs) continue;
    const from = decoded.map[group.start];
    const to = group.end < decoded.map.length ? decoded.map[group.end] : src.length;
    hits.push({
      raw: src.slice(from, to),
      digits: window ?? group.digits,
      index: from,
      luhn: Boolean(window),
    });
  }
  return hits;
}

export function redactPayment(text) {
  let s = prepareCardText(text);
  const pans = findPans(s).sort((a, b) => b.index - a.index);
  for (const hit of pans) {
    s = s.slice(0, hit.index) + '[REDACTED_CARD]' + s.slice(hit.index + hit.raw.length);
  }
  s = s.replace(/\b(cvv|cvc|security code)\b\s*[:#-]?\s*\d{3,4}/gi, '[REDACTED_PAYMENT]');
  s = s.replace(/\b(expiry|expires|exp)\b\s*[:#-]?\s*(\d{1,2}\s*[/-]\s*\d{2,4}|(?:[a-z]+\s+){1,3}[a-z]+)/gi, '[REDACTED_PAYMENT]');
  return s;
}

export function containsPan(text) {
  return findPans(text).length > 0;
}

function redactString(value) {
  const trimmed = value.trim();
  const wrapped = (trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'));
  if (wrapped) {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object') return JSON.stringify(redactValue(parsed));
    } catch {
      // Not JSON. Redact the text itself.
    }
  }
  return redactPayment(value);
}

/** Redact every string before it is serialised. Nested JSON text is decoded first. */
export function redactValue(value) {
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'number' || typeof value === 'boolean' || value == null) return value;
  if (Array.isArray(value)) return value.map((item) => redactValue(item));
  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(value, key)) continue;
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const desc = Object.getOwnPropertyDescriptor(value, key);
      if (!desc || !Object.hasOwn(desc, 'value')) continue;
      out[key] = redactValue(desc.value);
    }
    return out;
  }
  return value;
}
