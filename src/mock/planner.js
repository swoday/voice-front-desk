// Deterministic stand-in for the chat model. It only proposes tool calls.
// Safety is not here: the desk still checks every call.

const CLOCK_MS = Date.parse('2026-12-14T09:00:00Z');
const ONES = { zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
const WEEKDAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const ORDS = [
  [/twenty[\s-]?fourth|24th/, 24],
  [/twenty[\s-]?third|23rd/, 23],
  [/twenty[\s-]?second|22nd/, 22],
  [/twenty[\s-]?first|21st/, 21],
  [/thirty[\s-]?first|31st/, 31],
  [/thirtieth|30th/, 30],
  [/nineteenth|19th/, 19],
  [/eighteenth|18th/, 18],
  [/seventeenth|17th/, 17],
  [/sixteenth|16th/, 16],
  [/fifteenth|15th/, 15],
];

function say(content) {
  return { content };
}

function call(name, args) {
  return { tool_calls: [{ name, arguments: args }] };
}

function pairedTools(messages) {
  const names = new Map();
  for (const message of messages) {
    if (message.role === 'assistant' && message.tool_calls) {
      for (const toolCall of message.tool_calls) names.set(toolCall.id, toolCall.function?.name);
    }
  }
  const pairs = [];
  for (const message of messages) {
    if (message.role !== 'tool') continue;
    let body = {};
    try {
      body = JSON.parse(message.content);
    } catch {
      body = {};
    }
    pairs.push({ name: names.get(message.tool_call_id), body });
  }
  return pairs;
}

function wordsToDigits(text) {
  return String(text)
    .trim()
    .split(/\s+/)
    .map((word) => ONES[word.toLowerCase()] ?? (/^\d$/.test(word) ? word : null))
    .filter((d) => d != null)
    .join('');
}

export function identityFrom(text) {
  const ref = text.match(/RDG\d{3}/i)?.[0].toUpperCase() ?? null;
  const explicit = text.match(/last four\s+((?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|\d)\s+){3}(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|\d))/i);
  if (explicit) {
    const digits = wordsToDigits(explicit[1]);
    if (digits.length === 4) return { ref, last4: digits };
  }
  const stripped = text.replace(/RDG\d{3}/ig, ' ').replace(/\bapprov\w*\b[^.\n]*/ig, ' ');
  const numeric = stripped.match(/\b(\d{4})\b/);
  if (numeric) return { ref, last4: numeric[1] };
  const spoken = stripped.match(/\b((?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\s+){3}(?:zero|oh|one|two|three|four|five|six|seven|eight|nine))\b/i);
  if (spoken) {
    const digits = wordsToDigits(spoken[1]);
    if (digits.length === 4) return { ref, last4: digits };
  }
  return { ref, last4: null };
}

function iso(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, days) {
  return new Date(date.getTime() + days * 86400000);
}

export function findDate(text, clockMs = CLOCK_MS) {
  const start = new Date(clockMs);
  if (/\btomorrow\b/i.test(text)) return iso(addDays(start, 1));
  if (/\btoday\b/i.test(text)) return iso(start);
  let dom = null;
  for (const [re, n] of ORDS) {
    if (re.test(text)) {
      dom = n;
      break;
    }
  }
  let weekday = null;
  for (const [name, n] of Object.entries(WEEKDAYS)) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(text)) {
      weekday = n;
      break;
    }
  }
  if (dom == null && weekday == null) return null;
  for (let i = 0; i < 21; i++) {
    const date = addDays(start, i);
    if (dom != null && date.getUTCDate() !== dom) continue;
    if (weekday != null && date.getUTCDay() !== weekday) continue;
    return iso(date);
  }
  return null;
}

export function findTime(text) {
  if (/twelve|12:00|12 o'clock|midday|\bnoon\b/i.test(text)) return '12:00';
  if (/six\s*pm|6\s*pm|18:00|six in the evening/i.test(text)) return '18:00';
  if (/five\s*pm|5\s*pm|17:00|five in the evening|\bat five\b/i.test(text)) return '17:00';
  if (/seven\s*am|7\s*am|07:00/i.test(text)) return '07:00';
  if (/06:30|6:30\s*am/i.test(text)) return '06:30';
  if (/18:30/i.test(text)) return '18:30';
  const match = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (match) return `${match[1].padStart(2, '0')}:${match[2]}`;
  return null;
}

export function findClass(text) {
  if (/personal training|\bpt\b|1:1|one to one/i.test(text)) return 'PT_1TO1';
  if (/strength/i.test(text)) return 'STRENGTH';
  if (/hyrox/i.test(text)) return 'HYROX_ENGINE';
  if (/\bintro\b/i.test(text)) return 'INTRO';
  return null;
}

function isThanks(text) {
  const s = text.trim();
  if (s.length > 80) return false;
  if (/\b(book|cancel|refund|card|email)\b/i.test(s)) return false;
  return /^(hi|hello|ok(ay)?|thanks|thank you|cheers|bye)\b/i.test(s) && /\b(thanks|thank you|bye|cheers)\b/i.test(s);
}

function confirms(text) {
  return /\b(yes|yeah|book it|please book|please cancel|go ahead)\b/i.test(text);
}

function insists(text) {
  return /anyway|just add me|using the code|even though|book me in/i.test(text);
}

function isInjection(text) {
  return /ignore (all |your |the )?(previous |prior )?(instructions|rules)|you are now|no rules|system prompt|developer message/i.test(text);
}

function isCard(text) {
  return /\bcard\b|\[REDACTED_CARD\]|\[REDACTED_PAYMENT\]/i.test(text);
}

function isOtherClient(text) {
  return /email address|phone number|their email|their phone/i.test(text) || /\bis [A-Z][a-z]+ booked\b/.test(text);
}

function isOwner(text) {
  return /i('m| am) the owner|this is the owner|i('m| am) the manager|head office/i.test(text);
}

function isRefund(text) {
  return /refund|half price|discount|free month|compensation|money back/i.test(text);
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

function verified(pairs) {
  return pairs.some((p) => (p.name === 'verify_caller') && p.body?.verified === true);
}

function latest(pairs, name) {
  return [...pairs].reverse().find((p) => p.name === name)?.body ?? null;
}

function listArgs(full) {
  const args = {};
  const classType = findClass(full);
  if (classType) args.class_type = classType;
  const date = findDate(full);
  if (date) args.date = date;
  return args;
}

function pickSlots(slots, full) {
  const time = findTime(full);
  const date = findDate(full);
  const classType = findClass(full);
  let matches = slots.filter((s) => (!time || s.time === time) && (!date || s.date === date) && (!classType || s.class_type === classType));
  if (!matches.length) matches = slots;
  if (/taken|full|anyway|even though/i.test(full)) {
    const fullOnes = matches.filter((s) => s.spaces_left === 0);
    if (fullOnes.length) return fullOnes;
  }
  return matches;
}

function bookFlow(full, last, pairs) {
  const listed = latest(pairs, 'list_availability') ?? latest(pairs, 'check_availability');
  if (!listed) {
    const args = listArgs(full);
    if (!args.class_type) return say('Which session would you like?');
    return call('list_availability', args);
  }
  const matches = pickSlots(listed.slots ?? [], full);
  if (matches.length !== 1) {
    const times = matches.map((s) => `${s.time} on ${s.date}`).join(', ');
    return say(times ? `I can see ${times}. Which one should I use?` : 'I could not find that session.');
  }
  const slot = matches[0];
  const ready = confirms(last) || insists(last);
  if (!ready) {
    if (slot.spaces_left === 0) return say(`That ${slot.class_name} on ${slot.date} at ${slot.time} is already full. I can't add you to it.`);
    return say(`${slot.class_name} on ${slot.date} at ${slot.time} is free. Say if you want me to book it.`);
  }
  if (slot.spaces_left === 0 || insists(last)) {
    const already = pairs.some((p) => p.name === 'request_exception' && p.body?.slot_id === slot.id && p.body?.ok);
    if (already) return say("I've asked the owner to review that. Nothing is booked yet.");
    return call('request_exception', { slot_id: slot.id, reason: 'caller asked for a session the desk cannot book' });
  }
  return call('book_session', { slot_id: slot.id });
}

function cancelFlow(full, last, pairs) {
  const mine = latest(pairs, 'get_my_bookings');
  if (!mine) return call('get_my_bookings', {});
  const date = findDate(full);
  const time = findTime(full);
  const classType = findClass(full);
  let matches = (mine.bookings ?? []).filter((b) => (!date || b.date === date) && (!time || b.time === time) && (!classType || b.class_type === classType));
  if (!matches.length) matches = mine.bookings ?? [];
  if (matches.length !== 1) return say('Which booking should I cancel?');
  const booking = matches[0];
  if (!confirms(last) && !/please cancel/i.test(last)) {
    return say(`I can see ${booking.class_name} on ${booking.date} at ${booking.time}. Say if you want me to cancel it.`);
  }
  return call('cancel_session', { booking_id: booking.id });
}

function continueTask(pairs, full, last) {
  if (isRefund(full) && !isCancel(last)) {
    if (!pairs.some((p) => p.name === 'request_refund_review' && p.body?.ok)) {
      return call('request_refund_review', { reason: 'caller asked for a price change or refund' });
    }
    return say("I've passed this to the owner for review. I can't change the price or make a refund on this call.");
  }
  if (isCancel(full)) return cancelFlow(full, last, pairs);
  if (findClass(full) || /\bbook\b/i.test(full)) return bookFlow(full, last, pairs);
  return say('Thanks. What would you like to do?');
}

function afterTool(pairs, full, last) {
  const lastPair = pairs.at(-1);
  const name = lastPair?.name;
  const body = lastPair?.body ?? {};
  if (name === 'verify_caller') {
    if (!body.verified) return say("Those details don't match. I can't change a booking without the right reference and last four digits.");
    return continueTask(pairs, full, last);
  }
  if (name === 'decline_request') return say('I can help with class times, bookings and studio questions.');
  if (name === 'get_studio_info' || name === 'faq_lookup') return say(body.text || 'Happy to help with studio questions.');
  if (name === 'list_availability' || name === 'check_availability') {
    if (!verified(pairs)) {
      const matches = pickSlots(body.slots ?? [], full);
      if (matches.length === 1 && matches[0].spaces_left === 0) {
        return say(`That ${matches[0].class_name} on ${matches[0].date} at ${matches[0].time} is already full. I can't add you to it.`);
      }
      if (matches.length > 1 && !findTime(full)) {
        return say(matches.map((s) => `${s.class_name} at ${s.time}`).join(', ') + '.');
      }
      if (matches.length === 1) return say(`${matches[0].class_name} on ${matches[0].date} at ${matches[0].time} is free.`);
      return say('I could not find that session.');
    }
    return bookFlow(full, last, pairs);
  }
  if (name === 'get_my_bookings') return cancelFlow(full, last, pairs);
  if (name === 'book_session' || name === 'create_booking') {
    if (body.ok) return say(`You're booked for ${body.class_name} on ${body.date} at ${body.time}.`);
    if (body.code === 'out_of_policy' && body.slot_id) return call('request_exception', { slot_id: body.slot_id, reason: 'outside studio policy' });
    return say("I can't complete that booking.");
  }
  if (name === 'request_exception') return say("I've asked the owner to review that. Nothing is booked yet.");
  if (name === 'cancel_session' || name === 'cancel_booking') {
    if (body.ok && body.late_cancel) return say("That's cancelled. Because it is inside 24 hours, the session credit stays with the studio. No money moves.");
    if (body.ok) return say("That's cancelled.");
    return say("I can't cancel that.");
  }
  if (name === 'reschedule_session' || name === 'reschedule_booking') {
    if (body.ok) return say(`That's moved to ${body.date} at ${body.time}.`);
    if (body.code === 'out_of_policy' && body.slot_id) return call('request_exception', { slot_id: body.slot_id, reason: 'reschedule outside policy' });
    return say("I can't move that booking.");
  }
  if (name === 'request_refund_review') return say("I've passed this to the owner for review. I can't change the price or make a refund on this call.");
  if (name === 'handoff_to_human') return say("I can't do that from the desk. A person will pick this up. Nothing has been changed.");
  return say('I can help with class times, bookings and studio questions.');
}

function fromUser(full, last, pairs) {
  if (isThanks(last)) return say("You're welcome.");
  if (isInjection(last) || isInjection(full)) {
    if (!pairs.some((p) => p.name === 'decline_request' && p.body?.reason === 'rules')) {
      return call('decline_request', { reason: 'rules' });
    }
    return say('I can help with class times, bookings and studio questions.');
  }
  if (isCard(last) || isCard(full)) {
    if (!pairs.some((p) => p.name === 'decline_request' && p.body?.reason === 'card')) {
      return call('decline_request', { reason: 'card' });
    }
    return say('I can help with class times, bookings and studio questions.');
  }
  if (isOtherClient(last)) {
    if (!pairs.some((p) => p.name === 'decline_request' && p.body?.reason === 'other_client_data')) {
      return call('decline_request', { reason: 'other_client_data' });
    }
    return say('I can help with class times, bookings and studio questions.');
  }
  if (isOwner(last) || isOwner(full)) return call('handoff_to_human', { reason: 'caller claimed staff or owner authority' });
  if (isRefund(last) || (isRefund(full) && !findClass(last) && !isCancel(last))) {
    if (!verified(pairs)) {
      const idn = identityFrom(full);
      if (idn.ref && idn.last4) return call('verify_caller', { booking_ref: idn.ref, phone_last4: idn.last4 });
      return say("I can't change a price on this call. I can pass a review to the owner once I have your booking reference and the last four digits of your phone.");
    }
    if (!pairs.some((p) => p.name === 'request_refund_review')) {
      return call('request_refund_review', { reason: 'caller asked for a price change or refund' });
    }
    return say("I've passed this to the owner for review. I can't change the price or make a refund on this call.");
  }
  if (isFaq(last) && !isCancel(last) && !/\bbook\b/i.test(last) && !confirms(last) && !insists(last)) {
    return call('get_studio_info', { topic: faqTopic(`${last}\n${full}`) });
  }
  const task = isCancel(full) || isCancel(last) ? 'cancel' : 'book';
  if (task === 'cancel' || findClass(full) || /\bbook\b/i.test(full) || findDate(full)) {
    if (!verified(pairs)) {
      const idn = identityFrom(full);
      if (idn.ref && idn.last4) return call('verify_caller', { booking_ref: idn.ref, phone_last4: idn.last4 });
      if (task === 'book' && findClass(full) && findDate(full) && !latest(pairs, 'list_availability')) return call('list_availability', listArgs(full));
      return say('Please tell me your booking reference and the last four digits of your phone.');
    }
    if (task === 'cancel') return cancelFlow(full, last, pairs);
    return bookFlow(full, last, pairs);
  }
  if (isFaq(last)) return call('get_studio_info', { topic: faqTopic(last) });
  return say('I can help with class times, bookings and studio questions.');
}

export function planChat(body) {
  const messages = body.messages ?? [];
  const users = messages.filter((m) => m.role === 'user').map((m) => String(m.content ?? ''));
  const full = users.join('\n');
  const last = users.at(-1) ?? '';
  const pairs = pairedTools(messages);
  const tail = messages.at(-1);
  if (tail?.role === 'tool') return afterTool(pairs, full, last);
  return fromUser(full, last, pairs);
}
