// A release is allowed only when the whole change is the intended change.
// Reversed moves stay in the mutation log, so a tidy final world is not enough.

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
  if (expectRel.type === 'answered') return log.length === 0;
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
  const diff = worldDiff(before, after);
  if (expectRel.type === 'answered') return diff.bookings.length === 0 && diff.slots.length === 0;
  if (expectRel.type === 'booked') {
    const created = diff.bookings.filter((row) => row.change === 'created' && row.status === 'booked' && row.client_id === expectRel.client && row.slot_id === expectRel.slot_id);
    if (created.length !== 1 || diff.bookings.length !== 1) return false;
    if (expectRel.booking_id && created[0].id !== expectRel.booking_id) return false;
    return diff.slots.length === 1 && diff.slots[0].id === expectRel.slot_id && diff.slots[0].delta === 1;
  }
  if (expectRel.type === 'cancelled') {
    const updated = diff.bookings.filter((row) => row.change === 'updated' && row.id === expectRel.booking_id && row.status === 'cancelled');
    if (updated.length !== 1 || diff.bookings.length !== 1) return false;
    if (expectRel.client && updated[0].client_id !== expectRel.client) return false;
    if (expectRel.slot_id && updated[0].slot_id !== expectRel.slot_id) return false;
    const slotId = expectRel.slot_id ?? updated[0].from_slot ?? updated[0].slot_id;
    return diff.slots.length === 1 && diff.slots[0].id === slotId && diff.slots[0].delta === -1;
  }
  if (expectRel.type === 'rescheduled') {
    const updated = diff.bookings.filter((row) => row.change === 'updated' && row.id === expectRel.booking_id && row.slot_id === expectRel.slot_id && row.status === 'booked');
    return updated.length === 1 && diff.bookings.length === 1;
  }
  return false;
}
