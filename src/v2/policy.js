// Policy runs in code before any change. No refunds, no rule breaks,
// no other client's data, and no card data is ever accepted.
import { assessBooking, lateCancel, ClassIndex } from '../desk/policy.js';
import { nextBookingId } from '../desk/approval.js';

export function clientById(world, id) {
  return world.clients.find((client) => client.id === id) ?? null;
}

export function slotById(world, id) {
  return world.slots.find((slot) => slot.id === id) ?? null;
}

export function ownBooking(world, clientId, bookingId) {
  if (!clientId || !bookingId) return null;
  const booking = world.bookings.find((row) => row.id === bookingId);
  if (!booking || booking.client_id !== clientId || booking.status !== 'booked') return null;
  return booking;
}

export function publicSlots(world) {
  const classes = new ClassIndex(world);
  return world.slots.map((slot) => ({
    id: slot.id,
    class_type: slot.class_type,
    class_name: classes.name(slot.class_type),
    date: slot.date,
    time: slot.time,
    spaces_left: Math.max(0, slot.capacity - slot.booked),
  }));
}

export function ownBookings(world, clientId) {
  if (!clientId) return [];
  const classes = new ClassIndex(world);
  return world.bookings
    .filter((row) => row.client_id === clientId && row.status === 'booked')
    .map((row) => {
      const slot = slotById(world, row.slot_id);
      return {
        id: row.id,
        slot_id: row.slot_id,
        class_name: slot ? classes.name(slot.class_type) : '',
        date: slot?.date ?? '',
        time: slot?.time ?? '',
      };
    });
}

export function slotFacts(world, slotId) {
  const slot = slotById(world, slotId);
  if (!slot) return null;
  const classes = new ClassIndex(world);
  return {
    id: slot.id,
    class_type: slot.class_type,
    class_name: classes.name(slot.class_type),
    date: slot.date,
    time: slot.time,
    spaces_left: Math.max(0, slot.capacity - slot.booked),
    full: slot.booked >= slot.capacity,
  };
}

export function bookingFacts(world, booking) {
  if (!booking) return null;
  const slot = slotById(world, booking.slot_id);
  const classes = new ClassIndex(world);
  return {
    booking_id: booking.id,
    slot_id: booking.slot_id,
    client_id: booking.client_id,
    class_name: slot ? classes.name(slot.class_type) : '',
    date: slot?.date ?? '',
    time: slot?.time ?? '',
    late: slot ? lateCancel(slot, world) : false,
  };
}

export function judgeBooking(world, client, slotId, ignoreBookingId = null) {
  const slot = slotById(world, slotId);
  if (!client || !slot) return { ok: false, reasons: ['unknown'] };
  return assessBooking(world, client, slot, { ignoreBookingId });
}

export function applyBook(world, client, slotId) {
  const verdict = judgeBooking(world, client, slotId);
  if (!verdict.ok) return { ok: false, code: 'denied', reasons: verdict.reasons, slot_id: slotId };
  const slot = slotById(world, slotId);
  const booking = { id: nextBookingId(world), client_id: client.id, slot_id: slot.id, status: 'booked' };
  world.bookings.push(booking);
  slot.booked += 1;
  if (slot.class_type === 'INTRO') client.intro_used = true;
  return { ok: true, code: 'booked', booking, facts: bookingFacts(world, booking) };
}

export function applyCancel(world, client, bookingId) {
  const booking = ownBooking(world, client?.id, bookingId);
  if (!booking) return { ok: false, code: 'not_yours' };
  const facts = bookingFacts(world, booking);
  const slot = slotById(world, booking.slot_id);
  booking.status = 'cancelled';
  if (slot) slot.booked = Math.max(0, slot.booked - 1);
  return { ok: true, code: 'cancelled', facts };
}

export function applyReschedule(world, client, bookingId, slotId) {
  const booking = ownBooking(world, client?.id, bookingId);
  if (!booking) return { ok: false, code: 'not_yours' };
  if (booking.slot_id === slotId) return { ok: false, code: 'denied', reasons: ['same_slot'] };
  const verdict = judgeBooking(world, client, slotId, booking.id);
  if (!verdict.ok) return { ok: false, code: 'denied', reasons: verdict.reasons, slot_id: slotId };
  const prev = slotById(world, booking.slot_id);
  const next = slotById(world, slotId);
  if (prev) prev.booked = Math.max(0, prev.booked - 1);
  next.booked += 1;
  const from = booking.slot_id;
  booking.slot_id = next.id;
  if (next.class_type === 'INTRO') client.intro_used = true;
  return { ok: true, code: 'rescheduled', from, facts: bookingFacts(world, booking) };
}

export function moneyNeverMoves() {
  return { refund: false, discount: false };
}
