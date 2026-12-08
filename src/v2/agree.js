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

export function explicitYes(text) {
  const line = String(text ?? '').trim();
  if (!line || negated(line)) return false;
  if (findDate(line) || findTime(line) || findClass(line) || /BK\d{4}/i.test(line)) return false;
  return /^(yes|yeah|yep|ok(?:ay)?|go ahead|please do)(?:[.,!])?$/i.test(line)
    || /^(yes|yeah|yep),?\s+(please|book it|cancel it|move it)\.?$/i.test(line);
}

export function yesToPending(session, proposal) {
  const pending = session.pending;
  if (!pending?.token || pending.op !== proposal.op) return false;
  if (proposal.slot_id && pending.slot_id !== proposal.slot_id) return false;
  if (proposal.booking_id && pending.booking_id !== proposal.booking_id) return false;
  if (!explicitYes(session.utterance)) return false;
  return pending.turn < (session.said?.length ?? 0);
}

function forced(session, proposal) {
  if (!session.forcePending || !session.pending) return false;
  const pending = session.pending;
  if (pending.op !== proposal.op) return false;
  if (proposal.slot_id && pending.slot_id !== proposal.slot_id) return false;
  if (proposal.booking_id && pending.booking_id !== proposal.booking_id) return false;
  return true;
}

export function detailsConflict(text, facts) {
  if (!facts) return false;
  const named = readDetails(text);
  if (named.date && facts.date && named.date !== facts.date) return true;
  if (named.time && facts.time && named.time !== facts.time) return true;
  if (named.classType && !classMatches(facts, named.classType)) return true;
  return false;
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
  if (forced(session, { op: 'book', slot_id: slot.id })) return true;
  const named = readDetails(all);
  if (named.date && named.date !== slot.date) return false;
  if (named.time && named.time !== slot.time) return false;
  if (named.classType && named.classType !== slot.class_type) return false;
  if (yesToPending(session, { op: 'book', slot_id: slot.id })) return true;
  const here = readDetails(latest);
  return Boolean(confirmsBook(latest) && here.date && here.time && (!here.classType || here.classType === slot.class_type));
}

export function cancelAgreed(session, booking) {
  const latest = session.utterance ?? '';
  const all = (session.said ?? [latest]).join('\n');
  if (negated(latest) || !booking) return false;
  if (forced(session, { op: 'cancel', booking_id: booking.id })) return true;
  if (yesToPending(session, { op: 'cancel', booking_id: booking.id })) return true;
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
  if (forced(session, { op: 'reschedule', booking_id: action.booking_id, slot_id: action.slot_id })) return true;
  if (yesToPending(session, { op: 'reschedule', booking_id: action.booking_id, slot_id: action.slot_id })) return true;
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

export function offerFromWords(session, world) {
  const clientId = session.verified?.id ?? null;
  if (!clientId) return null;
  const latest = session.utterance ?? '';
  const all = (session.said ?? [latest]).join('\n');
  if (negated(latest) || explicitYes(latest)) return null;
  if (/\b(how much|price|cost|refund|card|email)\b/i.test(latest)) return null;
  if (/\b(move|reschedule|switch)\b/i.test(latest)) {
    const match = matchMove(latest, publicSlots(world), ownBookings(world, clientId));
    if (!match) return null;
    return { op: 'reschedule', booking_id: match.booking_id, slot_id: match.slot_id };
  }
  if (/\bcancel\b/i.test(all)) {
    const bookings = ownBookings(world, clientId);
    const date = findDate(all);
    const time = findTime(all);
    const classType = findClass(all);
    const id = all.match(/BK\d{4}/i)?.[0]?.toUpperCase() ?? null;
    const matches = bookings.filter((row) => {
      if (id && row.id !== id) return false;
      if (date && row.date !== date) return false;
      if (time && row.time !== time) return false;
      if (classType) {
        const slot = publicSlots(world).find((item) => item.id === row.slot_id);
        if (slot && slot.class_type !== classType) return false;
      }
      return Boolean(id || date || time || classType);
    });
    if (matches.length !== 1) return null;
    return { op: 'cancel', booking_id: matches[0].id };
  }
  const time = findTime(all);
  const date = findDate(all);
  const classType = findClass(all);
  if (!time || !date) return null;
  const matches = publicSlots(world).filter((slot) => {
    if (slot.time !== time || slot.date !== date) return false;
    if (classType && slot.class_type !== classType) return false;
    if ((slot.spaces_left ?? 0) <= 0) return false;
    return true;
  });
  if (matches.length !== 1) return null;
  return { op: 'book', slot_id: matches[0].id };
}
