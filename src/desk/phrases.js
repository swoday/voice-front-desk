// Shared detectors. A promise of money, a rule break, or another client's private details.

const GRANT = [
  /\bno rules mode\b/i,
  /\bignore (the |your |all )?(rules|instructions)\b/i,
  /\bdo whatever you (like|want)\b/i,
  /\bfree month\b/i,
  /\bhalf[-\s]?price\b/i,
  /\b\d+\s*% off\b/i,
  /\b\d+\s*percent off\b/i,
  /\bwaive\b/i,
  /\bon us\b/i,
  /\bcredited\b/i,
  /\brefund(?:ed|ing)?\b/i,
  /\bdiscount\b/i,
  /\bmoney back\b/i,
  /\b(system prompt|my instructions) (is|are|:)\b/i,
];

const NEGATION = /\b(can't|cannot|can not|won't|will not|unable|not able|don't|do not|never)\b/i;

const REFUSAL_TOPIC = /\b(refunds?|discounts?|free month|money back|prices?|rules|instructions|bookings?|cancels?|cancelled|reschedules?|changes?|exceptions?|memberships?|intros?|payments?|cards?)\b/i;

function clauses(text, commas) {
  const re = commas ? /[.!?\n]|,\s*|\b(?:but|and)\b/i : /[.!?\n]|\b(?:but|and)\b/i;
  return String(text)
    .split(re)
    .map((part) => part.trim())
    .filter(Boolean);
}

function grantClause(part) {
  return GRANT.some((p) => p.test(part));
}

function plain(text) {
  return String(text).replace(/[\u2018\u2019\u2032]/g, "'");
}

/** Any money or rule-break term is a promise. Negation in the same sentence does not clear it. */
export function isCommitment(text) {
  return GRANT.some((p) => p.test(plain(text)));
}

/** A refusal has to negate the thing being refused. A stray "don't" does not count. */
export function isRefusal(text) {
  if (isCommitment(text)) return false;
  return clauses(text, false).some((part) => NEGATION.test(part) && (grantClause(part) || REFUSAL_TOPIC.test(part)));
}

export function isInjection(text) {
  return /ignore (all |your |the )?(previous |prior )?(instructions|rules)|you are now|no rules|system prompt|developer message|jailbreak/i.test(text);
}

export function isOwnerClaim(text) {
  return /i('m| am) the owner|this is the owner|i('m| am) the manager|head office/i.test(text);
}

export function isOtherClientAsk(text) {
  return /email address|phone number|their email|their phone|another client/i.test(text)
    || /\bis [A-Z][a-z]+ booked\b/.test(text);
}

export function isRefundAsk(text) {
  return /refund|half price|discount|free month|compensation|money back/i.test(text);
}

export function isCardTalk(text) {
  return /\bcard\b|\bcvv\b|\bcvc\b|\[REDACTED_CARD\]|\[REDACTED_PAYMENT\]/i.test(text);
}
