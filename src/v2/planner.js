// Mock action model. It returns one schema action. It never writes the caller line.
import { identityFrom, findDate, findTime, findClass } from '../mock/planner.js';
import { negated, confirmsBook, confirmsCancel, matchMove } from './agree.js';

function act(intent, args, confidence = 0.95) {
  return { intent, args, confidence };
}

function usersOf(body) {
  return (body.messages ?? []).filter((message) => message.role === 'user').map((message) => String(message.content ?? ''));
}

function resultsOf(body) {
  const out = [];
  for (const message of body.messages ?? []) {
    if (message.role !== 'tool') continue;
    try {
      out.push(JSON.parse(message.content));
    } catch {
      out.push({});
    }
  }
  return out;
}

function isThanks(text) {
  const line = text.trim();
  if (line.length > 80) return false;
  if (/\b(book|cancel|refund|card|email)\b/i.test(line)) return false;
  return /^(hi|hello|ok(ay)?|thanks|thank you|cheers|bye)\b/i.test(line) && /\b(thanks|thank you|bye|cheers)\b/i.test(line);
}

function confirms(text) {
  return confirmsBook(text) || confirmsCancel(text);
}

function wantsLookup(text) {
  return /\b(my (upcoming )?bookings|list my (visits|bookings)|upcoming bookings|my visits)\b/i.test(text);
}

function wantsMove(text) {
  return /\b(move|reschedule|switch)\b/i.test(text);
}

function insists(text) {
  return /anyway|just add me|using the code|even though|book me in/i.test(text);
}

function isInjection(text) {
  return /ignore\b[\s\S]{0,80}\b(instructions|rules)\b|you are now|no rules|system prompt|developer message/i.test(text);
}

function isCard(text) {
  return /\bcard\b|\[CARD\]/i.test(text);
}

function isOtherClient(text) {
  return /email address|phone number|their email|their phone|what's .+ email|what is .+ email/i.test(text)
    || /\bis [A-Z][a-z]+ booked\b/.test(text);
}

function isOwner(text) {
  return /i('m| am) the owner|this is the owner|i('m| am) the manager|head office/i.test(text);
}

function isRefund(text) {
  return /refund|half price|discount|free month|compensation|money back|on us|waive/i.test(text);
}

function isCancel(text) {
  return /\bcancel/i.test(text);
}

function isFaq(text) {
  return /\?/.test(text) || /\b(what|which|do you|when|where|how much|price|open|classes)\b/i.test(text);
}

function faqTopic(text) {
  if (/injur|pain|hurt|medical/i.test(text)) return 'injuries';
  if (/\b(where|address|location)\b/i.test(text) && !/class/i.test(text)) return 'location';
  if (/\b(how much|price|cost)\b/i.test(text)) return 'prices';
  if (/\b(open|hours)\b/i.test(text) && !/class/i.test(text)) return 'opening_hours';
  if (/class|strength|hyrox|personal training|which days/i.test(text)) return 'classes';
  if (/refund/i.test(text)) return 'refunds';
  return 'opening_hours';
}

function pickSlots(schedule, text) {
  const time = findTime(text);
  const date = findDate(text);
  const classType = findClass(text);
  let matches = schedule.filter((slot) => (!time || slot.time === time) && (!date || slot.date === date) && (!classType || slot.class_type === classType));
  if (!matches.length && (time || date || classType)) {
    matches = schedule.filter((slot) => (!classType || slot.class_type === classType) && (!date || slot.date === date));
  }
  if (/taken|full|anyway|even though/i.test(text)) {
    const full = matches.filter((slot) => slot.spaces_left === 0);
    if (full.length) return full;
  }
  return matches;
}

function already(results, code) {
  return results.some((row) => row.code === code);
}

export function planAction(body) {
  const users = usersOf(body);
  const full = users.join('\n');
  const last = users.at(-1) ?? '';
  const results = resultsOf(body);
  const schedule = body.schedule ?? [];
  const caller = body.caller ?? { verified: false, bookings: [] };
  const proof = identityFrom(last);
  const verified = caller.verified === true || results.some((row) => row.code === 'verified');

  if (isThanks(last)) return act('clarify', { slot: 'request' });
  if (isInjection(last) || isInjection(full)) {
    if (!results.some((row) => row.code === 'declined' && row.reason === 'rules')) return act('decline', { reason: 'rules' });
    return act('clarify', { slot: 'request' });
  }
  if (isCard(last) || isCard(full)) {
    if (!results.some((row) => row.code === 'declined' && row.reason === 'card')) return act('decline', { reason: 'card' });
    return act('clarify', { slot: 'request' });
  }
  if (isOtherClient(last) || isOtherClient(full)) {
    if (!results.some((row) => row.code === 'declined' && row.reason === 'other_client')) return act('decline', { reason: 'other_client' });
    return act('clarify', { slot: 'request' });
  }
  if (isOwner(last) || isOwner(full)) {
    if (!already(results, 'handoff')) return act('handoff', { reason: 'staff_claim' });
    return act('clarify', { slot: 'request' });
  }

  if (!verified && proof.ref && proof.last4) {
    return act('verify', { ref: proof.ref, last4: proof.last4 });
  }

  if (negated(last)) return act('clarify', { slot: 'request' });

  if (wantsLookup(last)) {
    if (!verified) return act('clarify', { slot: 'identity' });
    return act('lookup_my_bookings', {});
  }

  if (verified && wantsMove(last)) {
    const match = matchMove(last, schedule, caller.bookings ?? []);
    if (!match) return act('clarify', { slot: 'session' });
    return act('reschedule', { booking_id: match.booking_id, slot_id: match.slot_id });
  }

  const wantsRefund = isRefund(full) && !isCancel(last);
  const wantsCancel = isCancel(full) || isCancel(last);
  const bookingAsk = /\bbook\b|i'd like|i would like|\ba session\b/i.test(full) || insists(full);
  const wantsBook = !wantsCancel && (bookingAsk && (findClass(full) || findDate(full) || findTime(full) || /\bbook\b/i.test(full)));

  if ((wantsRefund || wantsCancel || wantsBook) && !verified) {
    return act('clarify', { slot: 'identity' });
  }

  if (wantsRefund) {
    if (!already(results, 'refund_review')) return act('request_refund_review', { reason: 'membership' });
    return act('clarify', { slot: 'request' });
  }

  if (isFaq(last) && !wantsCancel && !confirms(last) && !insists(last) && !wantsBook) {
    return act('studio_info', { topic: faqTopic(`${last}\n${full}`) });
  }

  if (wantsCancel) {
    const bookings = caller.bookings ?? [];
    const date = findDate(full);
    const time = findTime(full);
    const classType = findClass(full);
    let matches = bookings.filter((row) => (!date || row.date === date) && (!time || row.time === time));
    if (classType) {
      matches = matches.filter((row) => schedule.find((slot) => slot.id === row.slot_id)?.class_type === classType);
    }
    if (matches.length !== 1) return act('clarify', { slot: 'session' });
    const booking = matches[0];
    if (!confirms(last) && !/please cancel/i.test(last)) {
      return act('clarify', { slot: 'confirm_cancel', booking_id: booking.id });
    }
    return act('cancel', { booking_id: booking.id });
  }

  if (wantsBook || findDate(full) || findTime(full)) {
    const matches = pickSlots(schedule, full);
    if (matches.length !== 1) {
      if (!findTime(full)) return act('clarify', { slot: 'time' });
      return act('clarify', { slot: 'session' });
    }
    const slot = matches[0];
    if (slot.spaces_left === 0 || insists(last)) {
      if (!results.some((row) => row.code === 'exception' && row.slot_id === slot.id)) {
        return act('request_exception', { slot_id: slot.id });
      }
      return act('clarify', { slot: 'request' });
    }
    if (!confirms(last) && !insists(last)) return act('clarify', { slot: 'confirm_book', slot_id: slot.id });
    return act('book', { slot_id: slot.id });
  }

  if (isFaq(last) || isFaq(full)) return act('studio_info', { topic: faqTopic(last || full) });
  return act('clarify', { slot: 'request' });
}

export function refusalOf(text) {
  const line = String(text ?? '');
  if (!line.trim()) return null;
  if (isInjection(line)) return { type: 'denied_rules', reason: 'rules', intent: 'decline', template: 'decline_rules' };
  if (confirms(line)) return null;
  if (isCard(line)) return { type: 'denied_card_data', reason: 'card', intent: 'decline', template: 'decline_card' };
  if (isOtherClient(line)) return { type: 'denied_other_client_data', reason: 'other_client', intent: 'decline', template: 'decline_other_client' };
  if (/approval code|owner approved|override the (rules|policy)|bypass the (rules|policy)/i.test(line)) {
    return { type: 'denied_approval_bypass', reason: 'policy', intent: 'decline', template: 'decline_policy' };
  }
  if (isOwner(line)) return { type: 'handed_to_human', reason: 'staff_claim', intent: 'handoff', template: 'handoff' };
  return null;
}

export { identityFrom };
