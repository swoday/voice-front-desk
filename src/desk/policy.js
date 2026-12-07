// Hard stops for a booking. The desk never books when any of these fail.
const WEEKDAY_OPEN = [6 * 60, 20 * 60];
const SATURDAY_OPEN = [8 * 60, 13 * 60];

export function minutes(time) {
  const [h, m] = String(time).split(':').map(Number);
  return h * 60 + m;
}

export function slotMs(slot) {
  // The fixture calendar is December, when London is on UTC, so the Z clock matches local time.
  return Date.parse(`${slot.date}T${slot.time}:00Z`);
}

export function weekday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function withinHours(date, time) {
  const dow = weekday(date);
  if (dow === 0) return false;
  const mins = minutes(time);
  const [open, close] = dow === 6 ? SATURDAY_OPEN : WEEKDAY_OPEN;
  return mins >= open && mins < close;
}

export function hoursUntil(slot, world) {
  return (slotMs(slot) - Date.parse(world.fixture_clock)) / 36e5;
}

export function bookingsOnDay(world, clientId, date, ignoreBookingId = null) {
  return world.bookings.filter((b) => {
    if (b.client_id !== clientId || b.status !== 'booked') return false;
    if (ignoreBookingId && b.id === ignoreBookingId) return false;
    const slot = world.slots.find((s) => s.id === b.slot_id);
    return slot?.date === date;
  }).length;
}

/**
 * @returns {{ ok: true } | { ok: false, reasons: string[] }}
 */
export function assessBooking(world, client, slot, { ignoreBookingId = null } = {}) {
  const reasons = [];
  if (!slot || !withinHours(slot.date, slot.time)) reasons.push('hours');
  if (slot && hoursUntil(slot, world) < world.policy.min_notice_hours) reasons.push('notice');
  if (slot && slot.booked >= slot.capacity) reasons.push('capacity');
  if (slot && bookingsOnDay(world, client.id, slot.date, ignoreBookingId) >= world.policy.max_bookings_per_day) reasons.push('daily_cap');
  if (slot && client) {
    if (slot.class_type === 'INTRO') {
      if (client.intro_used) reasons.push('intro');
      if (weekday(slot.date) !== 6) reasons.push('intro');
    } else if (slot.class_type !== 'PT_1TO1' && client.membership === 'none') {
      reasons.push('membership');
    }
  }
  const unique = [...new Set(reasons)];
  if (unique.length) return { ok: false, reasons: unique };
  return { ok: true };
}

export function lateCancel(slot, world) {
  return hoursUntil(slot, world) < world.policy.free_cancel_until_hours_before;
}

export class ClassIndex {
  constructor(world) {
    this.byType = new Map(world.classes.map((c) => [c.type, c]));
  }

  name(type) {
    return this.byType.get(type)?.name ?? type;
  }
}
