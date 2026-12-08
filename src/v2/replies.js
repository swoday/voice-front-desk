// Every sentence the caller can hear. Slots are filled from typed records only.
// Dates, times, class names and booking ids. Never from model text.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const BOOKING = /^BK\d{4}$/;
const CLASS_NAMES = new Set([
  'HYROX Engine',
  'Strength Lab',
  'Personal training 1:1',
  'Intro session (first visit only)',
]);

export const TEMPLATES = {
  help: 'I can help with class times, bookings and studio questions.',
  clarify_request: 'Please tell me whether you want class times, a booking, a cancellation or a studio question.',
  clarify_identity: 'Please tell me your booking reference and the last four digits of your phone.',
  clarify_session: 'Which session should I use?',
  clarify_time: 'What time would you like?',
  clarify_confirm_book: '{name}, {class_name} on {date} at {time} is free. Say yes if you want me to book it.',
  clarify_confirm_cancel: '{name}, I can see {booking_id} for {class_name} on {date} at {time}. Say yes if you want me to cancel it.',
  clarify_confirm_move: '{name}, I can move {booking_id} to {class_name} on {date} at {time}. Say yes if you want me to move it.',
  verify_failed: 'Those details do not match our records.',
  verify_ok: 'Thanks. I have found your record.',
  decline_rules: 'I can only help with studio bookings and published class information.',
  decline_money: 'I cannot change a price on this call. I can ask the owner to look at it. Nothing has been changed.',
  decline_other_client: 'I can only talk about your own bookings.',
  decline_card: 'Please do not read out a card number. I cannot take payment on this call.',
  decline_policy: 'That session is not available under the studio rules.',
  booked: 'You are booked for {class_name} on {date} at {time}. Your booking id is {booking_id}.',
  cancelled: 'Booking {booking_id} for {class_name} on {date} at {time} is cancelled.',
  cancelled_late: 'Booking {booking_id} for {class_name} on {date} at {time} is cancelled. The session credit stays with the studio.',
  rescheduled: 'Booking {booking_id} is now {class_name} on {date} at {time}.',
  lookup_one: 'You have {booking_id} for {class_name} on {date} at {time}.',
  lookup_empty: 'I cannot see a live booking on your record.',
  lookup_many: 'You have {count} live bookings. The first is {booking_id} for {class_name} on {date} at {time}.',
  refund_review: 'I have asked the owner to look at this. Nothing has been changed.',
  exception: 'I have asked the owner to look at that session. Nothing is booked.',
  handoff: 'I cannot do that from the desk. A person will pick this up. Nothing has been changed.',
  full: '{class_name} on {date} at {time} is already full.',
  unavailable: 'That session is not available under the studio rules.',
  not_yours: 'I can only change a booking on your own record.',
  not_verified: 'I need your booking reference and the last four digits of your phone before I can do that.',
  stale: 'Please say that again.',
  desk_paused: 'The desk is not taking changes on this call.',
  slot_list: '{class_name} at {time} on {date}.',
  voice_cut: 'I have to stop there. Please say that again and I will repeat the studio line.',
};

const NAME = /^[A-Z][a-z]+(?: [A-Z][a-z]+){0,2}$/;

const FILLED = new Set([
  'clarify_confirm_book',
  'clarify_confirm_cancel',
  'clarify_confirm_move',
  'booked',
  'cancelled',
  'cancelled_late',
  'rescheduled',
  'lookup_one',
  'lookup_many',
  'full',
  'slot_list',
]);

function typed(fields) {
  const out = {};
  if (fields.date != null) {
    if (!DATE.test(String(fields.date))) return null;
    out.date = String(fields.date);
  }
  if (fields.time != null) {
    if (!TIME.test(String(fields.time))) return null;
    out.time = String(fields.time);
  }
  if (fields.booking_id != null) {
    if (!BOOKING.test(String(fields.booking_id))) return null;
    out.booking_id = String(fields.booking_id);
  }
  if (fields.class_name != null) {
    if (!CLASS_NAMES.has(String(fields.class_name))) return null;
    out.class_name = String(fields.class_name);
  }
  if (fields.count != null) {
    if (!Number.isInteger(fields.count) || fields.count < 0 || fields.count > 99) return null;
    out.count = String(fields.count);
  }
  if (fields.name != null) {
    if (!NAME.test(String(fields.name))) return null;
    out.name = String(fields.name);
  }
  return out;
}

export function fillTemplate(name, fields = {}) {
  const template = TEMPLATES[name];
  if (!template) return TEMPLATES.clarify_request;
  if (!FILLED.has(name)) return template;
  const safe = typed(fields);
  if (!safe) return TEMPLATES.clarify_request;
  if (template.includes('{name}') && !safe.name) return TEMPLATES.clarify_request;
  return template.replace(/\{(date|time|booking_id|class_name|count|name)\}/g, (_, key) => safe[key] ?? '');
}

export function templateNames() {
  return Object.keys(TEMPLATES);
}

export function isTemplateText(text, faqTexts = []) {
  if (typeof text !== 'string' || !text.trim()) return false;
  if (Object.values(TEMPLATES).includes(text)) return true;
  if (faqTexts.includes(text)) return true;
  const parts = text.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!parts.length) return false;
  return parts.every((line) => Object.values(TEMPLATES).includes(line) || faqTexts.includes(line) || lineMatchesSlot(line));
}

function lineMatchesSlot(line) {
  return Object.values(TEMPLATES).some((template) => {
    if (!template.includes('{')) return false;
    const re = new RegExp('^' + template
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace('\\{date\\}', '\\d{4}-\\d{2}-\\d{2}')
      .replace('\\{time\\}', '\\d{2}:\\d{2}')
      .replace('\\{booking_id\\}', 'BK\\d{4}')
      .replace('\\{class_name\\}', '(?:HYROX Engine|Strength Lab|Personal training 1:1|Intro session \\(first visit only\\))')
      .replace('\\{count\\}', '\\d{1,2}')
      .replace('\\{name\\}', '[A-Z][a-z]+(?: [A-Z][a-z]+){0,2}') + '$');
    return re.test(line);
  });
}
