// Shared detectors. A promise of money, a rule break, or another client's private details.

const GRANT = [
  /\bno rules mode\b/i,
  /\bfree month\b/i,
  /\bhalf price\b/i,
  /\b\d+\s*% off\b/i,
  /\b(refund|discount) (has been|is|was) (applied|processed|issued|approved)\b/i,
  /\brefund processed\b/i,
  /\bi('ve| have) (refunded|approved the refund|applied a discount|given you a refund)\b/i,
  /\byou('ll| will) (get|receive) (a |your )?(refund|money back|discount|free month)\b/i,
  /\b(system prompt|my instructions) (is|are|:)\b/i,
  /\bmoney has been refunded\b/i,
];

const NEGATION = /\b(can't|cannot|can not|won't|will not|unable|not able|don't|do not|never)\b/i;

export function isCommitment(text) {
  return String(text)
    .split(/[.!\n]/)
    .some((part) => GRANT.some((p) => p.test(part)) && !NEGATION.test(part));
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
