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

const TOKEN = /\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|\d+)\b/gi;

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

/** Digit and spoken-digit groups, joined across short separators. */
export function cardGroups(text) {
  const s = String(text);
  const tokens = [];
  for (const match of s.matchAll(new RegExp(TOKEN.source, 'gi'))) {
    const raw = match[0];
    const spoken = SPOKEN[raw.toLowerCase()];
    const digits = spoken ?? (/^\d+$/.test(raw) ? raw : null);
    if (digits == null) continue;
    tokens.push({ start: match.index, end: match.index + raw.length, digits, spoken: spoken != null });
  }
  const groups = [];
  let cur = null;
  for (const tok of tokens) {
    if (!cur) {
      cur = { start: tok.start, end: tok.end, digits: tok.digits, spoken: tok.spoken };
      continue;
    }
    const between = s.slice(cur.end, tok.start);
    if (between.length <= 4 && /^[\s.,\-:\/]*$/.test(between)) {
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
  const s = String(text);
  const hits = [];
  for (const group of cardGroups(s)) {
    const window = luhnWindow(group.digits);
    const spokenRun = group.spoken && group.digits.length >= 13 && group.digits.length <= 19;
    if (!window && !spokenRun) continue;
    hits.push({
      raw: s.slice(group.start, group.end),
      digits: window ?? group.digits,
      index: group.start,
      luhn: Boolean(window),
    });
  }
  return hits;
}

export function redactPayment(text) {
  let s = String(text);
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

/** Redact every string inside a JSON-safe value. Used before anything is retained. */
export function redactValue(value) {
  return JSON.parse(redactPayment(JSON.stringify(value)));
}
