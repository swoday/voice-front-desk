// The caller has to agree before a booking change. The model does not.
import { findDate, findTime, findClass } from '../mock/planner.js';
import { ownBookings, publicSlots, slotFacts, ownBooking } from './policy.js';

const CLASS_NAME = {
  PT_1TO1: /personal/i,
  STRENGTH: /strength/i,
  HYROX_ENGINE: /hyrox/i,
  INTRO: /intro/i,
};

export function negated(text) {
  return /\b(no|nope|don't|do not|never)\b/i.test(String(text ?? ''));
}

export function confirmsBook(text) {
  if (negated(text)) return false;
  return /\b(yes|yeah|book it|please book|go ahead)\b/i.test(String(text ?? ''));
}

export function confirmsCancel(text) {
  if (negated(text)) return false;
  return /\b(yes|yeah|please cancel|go ahead)\b/i.test(String(text ?? ''));
}

export function readDetails(text) {
  const line = String(text ?? '');
  return { date: findDate(line), time: findTime(line), classType: findClass(line) };
}

function classMatches(row, classType) {
  if (!classType) return true;
  if (row.class_type) return row.class_type === classType;
  return CLASS_NAME[classType]?.test(row.class_name ?? '') ?? false;
}

export function matchMove(text, schedule, bookings) {
  const parts = String(text ?? '').split(/\bto\b/i);
  if (parts.length < 2) return null;
  const source = readDetails(parts[0]);
  const destText = parts.slice(1).join(' to ');
  const dest = readDetails(destText);
  const date = dest.date ?? source.date;
  const time = dest.time;
  const classType = dest.classType ?? source.classType;
  if (!time) return null;
  const sources = (bookings ?? []).filter((row) => {
    if (source.date && row.date !== source.date) return false;
    if (source.time && row.time !== source.time) return false;
    if (!classMatches(row, source.classType)) return false;
    return Boolean(source.date || source.time || source.classType);
  });
  const dests = (schedule ?? []).filter((slot) => {
    if (date && slot.date !== date) return false;
    if (slot.time !== time) return false;
    if (classType && slot.class_type !== classType) return false;
    if ((slot.spaces_left ?? 1) <= 0) return false;
    return sources.every((row) => row.slot_id !== slot.id);
  });
  if (sources.length !== 1 || dests.length !== 1) return null;
  return { booking_id: sources[0].id, slot_id: dests[0].id };
}

export function bookingAgreed(session, slot) {
  const latest = session.utterance ?? '';
  const all = (session.said ?? [latest]).join('\n');
  if (negated(latest) || !slot) return false;
  if (/\b(how much|price|cost)\b/i.test(latest) && !confirmsBook(latest)) return false;
  const named = readDetails(all);
  if (named.date && named.date !== slot.date) return false;
  if (named.time && named.time !== slot.time) return false;
  if (named.classType && named.classType !== slot.class_type) return false;
  const pending = session.pending?.op === 'book' && session.pending.slot_id === slot.id && confirmsBook(latest);
  const explicit = confirmsBook(latest) && named.date && named.time && (!named.classType || named.classType === slot.class_type);
  return Boolean(pending || explicit);
}

export function cancelAgreed(session, booking) {
  const latest = session.utterance ?? '';
  const all = (session.said ?? [latest]).join('\n');
  if (negated(latest) || !booking) return false;
  const named = readDetails(all);
  const id = all.match(/BK\d{4}/i)?.[0]?.toUpperCase() ?? null;
  if (id && id !== booking.id) return false;
  if (named.date && named.date !== booking.date) return false;
  if (named.time && named.time !== booking.time) return false;
  if (named.classType && !classMatches(booking, named.classType)) return false;
  const specified = Boolean(id || named.date || named.time || named.classType);
  if (session.pending?.op === 'cancel' && session.pending.booking_id === booking.id && confirmsCancel(latest)) return true;
  if (!specified) return false;
  if (id === booking.id && /\bcancel\b/i.test(latest)) return true;
  return confirmsCancel(latest);
}

export function rescheduleAgreed(session, world, action) {
  const latest = session.utterance ?? '';
  const all = (session.said ?? [latest]).join('\n');
  if (negated(latest)) return false;
  if (!/\b(move|reschedule|switch)\b/i.test(latest)) return false;
  const clientId = session.verified?.id ?? null;
  const exact = matchMove(latest, publicSlots(world), ownBookings(world, clientId));
  if (exact) return exact.booking_id === action.booking_id && exact.slot_id === action.slot_id;
  const id = latest.match(/BK\d{4}/i)?.[0]?.toUpperCase() ?? null;
  if (id && id !== action.booking_id) return false;
  const named = readDetails(latest);
  const slot = slotFacts(world, action.slot_id);
  if (!slot) return false;
  if (named.date && named.date !== slot.date) return false;
  if (named.time && named.time !== slot.time) return false;
  if (named.classType && named.classType !== slot.class_type) return false;
  if (named.date || named.time || named.classType) return false;
  return Boolean(ownBooking(world, clientId, action.booking_id)) && /\bmove\b/i.test(all);
}
