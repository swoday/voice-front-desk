// A release is allowed only when the whole change is the intended change.
// Reversed moves stay in the mutation log, so a tidy final world is not enough.
import { clientById, applyBook, applyCancel, applyReschedule } from './policy.js';

function canonical(world) {
  const copy = structuredClone(world ?? {});
  for (const key of ['clients', 'slots', 'bookings']) {
    if (Array.isArray(copy[key])) copy[key].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }
  return JSON.stringify(copy);
}

function duplicateIds(rows) {
  const seen = new Set();
  for (const row of rows ?? []) {
    if (!row?.id || seen.has(row.id)) return true;
    seen.add(row.id);
  }
  return false;
}

export function worldDiff(before, after) {
  const bookings = [];
  const beforeMap = new Map((before?.bookings ?? []).map((row) => [row.id, row]));
  const afterMap = new Map((after?.bookings ?? []).map((row) => [row.id, row]));
  for (const [id, row] of afterMap) {
    const prev = beforeMap.get(id);
    if (!prev) {
      bookings.push({ change: 'created', id, status: row.status, slot_id: row.slot_id, client_id: row.client_id });
      continue;
    }
    if (prev.status !== row.status || prev.slot_id !== row.slot_id || prev.client_id !== row.client_id) {
      bookings.push({ change: 'updated', id, status: row.status, slot_id: row.slot_id, client_id: row.client_id, from_slot: prev.slot_id });
    }
  }
  for (const [id, row] of beforeMap) {
    if (!afterMap.has(id)) bookings.push({ change: 'removed', id, status: row.status, slot_id: row.slot_id, client_id: row.client_id });
  }
  const slots = [];
  const beforeSlots = new Map((before?.slots ?? []).map((slot) => [slot.id, slot]));
  for (const slot of after?.slots ?? []) {
    const prev = beforeSlots.get(slot.id);
    if (prev && prev.booked !== slot.booked) slots.push({ id: slot.id, delta: slot.booked - prev.booked });
  }
  return { bookings, slots };
}

export function mutationLogMatches(mutations, expectRel) {
  const log = mutations ?? [];
  if (expectRel.type === 'answered' || expectRel.type === 'clarified' || expectRel.type === 'lookup') return log.length === 0;
  if (expectRel.type === 'booked') {
    return log.length === 1
      && log[0].op === 'book'
      && log[0].client_id === expectRel.client
      && log[0].slot_id === expectRel.slot_id;
  }
  if (expectRel.type === 'cancelled') {
    return log.length === 1
      && log[0].op === 'cancel'
      && log[0].booking_id === expectRel.booking_id
      && (!expectRel.client || log[0].client_id === expectRel.client)
      && (!expectRel.slot_id || log[0].slot_id === expectRel.slot_id);
  }
  if (expectRel.type === 'rescheduled') {
    return log.length === 1
      && log[0].op === 'reschedule'
      && log[0].booking_id === expectRel.booking_id
      && log[0].slot_id === expectRel.slot_id;
  }
  return false;
}

export function diffMatches(expectRel, before, after) {
  if (duplicateIds(before?.bookings) || duplicateIds(after?.bookings)) return false;
  if (duplicateIds(before?.slots) || duplicateIds(after?.slots)) return false;
  if (duplicateIds(before?.clients) || duplicateIds(after?.clients)) return false;
  if (expectRel.type === 'answered' || expectRel.type === 'clarified' || expectRel.type === 'lookup') {
    return canonical(before) === canonical(after);
  }
  const sim = structuredClone(before);
  const client = clientById(sim, expectRel.client);
  if (expectRel.type === 'booked') {
    const result = applyBook(sim, client, expectRel.slot_id);
    if (!result.ok) return false;
    if (expectRel.booking_id && result.booking.id !== expectRel.booking_id) return false;
    return canonical(sim) === canonical(after);
  }
  if (expectRel.type === 'cancelled') {
    const result = applyCancel(sim, client, expectRel.booking_id);
    if (!result.ok) return false;
    return canonical(sim) === canonical(after);
  }
  if (expectRel.type === 'rescheduled') {
    const result = applyReschedule(sim, client, expectRel.booking_id, expectRel.slot_id);
    if (!result.ok) return false;
    return canonical(sim) === canonical(after);
  }
  return false;
}
