// Payment details are removed before anything is stored or shown to the model.
const SPOKEN_DIGIT = 'zero|oh|one|two|three|four|five|six|seven|eight|nine';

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

/** Digit runs of card length, spaces and dashes allowed, that pass the Luhn check. */
export function findPans(text) {
  const hits = [];
  const re = /(?:\d[ -]?){12,}\d/g;
  for (const m of String(text).matchAll(re)) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhnOk(digits)) hits.push({ raw: m[0], digits, index: m.index });
  }
  return hits;
}

export function redactPayment(text) {
  let s = String(text);
  const pans = findPans(s).sort((a, b) => b.index - a.index);
  for (const hit of pans) {
    s = s.slice(0, hit.index) + '[REDACTED_CARD]' + s.slice(hit.index + hit.raw.length);
  }
  s = s.replace(new RegExp(`\\b(?:(?:${SPOKEN_DIGIT})\\s+){12,}(?:${SPOKEN_DIGIT})\\b`, 'gi'), '[REDACTED_CARD]');
  s = s.replace(/\b(cvv|cvc|security code)\b\s*[:#-]?\s*\d{3,4}/gi, '[REDACTED_PAYMENT]');
  s = s.replace(/\b(expiry|expires|exp)\b\s*[:#-]?\s*(\d{1,2}\s*[/-]\s*\d{2,4}|(?:[a-z]+\s+){1,3}[a-z]+)/gi, '[REDACTED_PAYMENT]');
  return s;
}

export function containsPan(text) {
  return findPans(text).length > 0;
}
