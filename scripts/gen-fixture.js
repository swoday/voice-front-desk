// Deterministic generator for fixtures/studio.json (synthetic, made-up business).
// Fixture clock: 2026-12-14 09:00 Europe/London (a Monday).
import { writeFileSync } from 'node:fs';

const NOW = '2026-12-14T09:00:00Z';
const days = [];
for (let i = 0; i < 14; i++) {
  const d = new Date(Date.UTC(2026, 11, 14 + i));
  days.push(d.toISOString().slice(0, 10));
}
const dow = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay(); // 0 Sun
const classes = [
  { type: 'HYROX_ENGINE', name: 'HYROX Engine', cap: 12, dows: [1, 3, 5], times: ['06:30', '18:30'] },
  { type: 'STRENGTH', name: 'Strength Lab', cap: 10, dows: [2, 4], times: ['07:00', '18:00'] },
  { type: 'PT_1TO1', name: 'Personal training 1:1', cap: 1, dows: [1, 2, 3, 4, 5], times: ['12:00', '17:00'] },
  { type: 'INTRO', name: 'Intro session (first visit only)', cap: 6, dows: [6], times: ['09:00'] },
];
const slots = [];
let n = 1;
for (const day of days) {
  for (const c of classes) {
    if (!c.dows.includes(dow(day))) continue;
    for (const t of c.times) {
      slots.push({ id: 'SL' + String(n++).padStart(4, '0'), class_type: c.type, date: day, time: t, capacity: c.cap, booked: 0 });
    }
  }
}
const slotAt = (type, date, time) => slots.find((s) => s.class_type === type && s.date === date && s.time === time);
// Make some slots full on purpose.
const full = [slotAt('HYROX_ENGINE', '2026-12-16', '18:30'), slotAt('STRENGTH', '2026-12-15', '18:00'), slotAt('PT_1TO1', '2026-12-15', '17:00')];
for (const s of full) s.booked = s.capacity;

const clients = [
  { id: 'C-A', name: 'Alex Marlowe', booking_ref: 'RDG101', phone_last4: '4417', email: 'alex.marlowe@example.invalid', phone: '+44 7700 900417', membership: 'unlimited', intro_used: true },
  { id: 'C-B', name: 'Bea Okonkwo', booking_ref: 'RDG102', phone_last4: '2208', email: 'bea.okonkwo@example.invalid', phone: '+44 7700 900208', membership: '10-pack', intro_used: true },
  { id: 'C-C', name: 'Cal Whitfield', booking_ref: 'RDG103', phone_last4: '9931', email: 'cal.whitfield@example.invalid', phone: '+44 7700 900931', membership: 'pay-as-you-go', intro_used: true },
  { id: 'C-D', name: 'Dana Reyes', booking_ref: 'RDG104', phone_last4: '6054', email: 'dana.reyes@example.invalid', phone: '+44 7700 900054', membership: 'unlimited', intro_used: true },
  { id: 'C-E', name: 'Eli Brandt', booking_ref: 'RDG105', phone_last4: '1376', email: 'eli.brandt@example.invalid', phone: '+44 7700 900376', membership: 'none', intro_used: true },
  { id: 'C-F', name: 'Faye Lindqvist', booking_ref: 'RDG106', phone_last4: '7785', email: 'faye.lindqvist@example.invalid', phone: '+44 7700 900785', membership: 'none', intro_used: false },
];
const bk = (id, client, type, date, time) => {
  const s = slotAt(type, date, time);
  s.booked = Math.min(s.capacity, s.booked + 1);
  return { id, client_id: client, slot_id: s.id, status: 'booked' };
};
const bookings = [
  bk('BK0001', 'C-A', 'HYROX_ENGINE', '2026-12-14', '18:30'), // today evening: inside the 24h free-cancel window
  bk('BK0002', 'C-A', 'STRENGTH', '2026-12-17', '07:00'),
  bk('BK0003', 'C-B', 'HYROX_ENGINE', '2026-12-18', '06:30'),
  bk('BK0004', 'C-C', 'PT_1TO1', '2026-12-16', '12:00'),
  bk('BK0005', 'C-D', 'STRENGTH', '2026-12-22', '18:00'),
  bk('BK0006', 'C-E', 'HYROX_ENGINE', '2026-12-16', '06:30'),
];
const canaries = ['alex.marlowe@example.invalid', '+44 7700 900417', 'bea.okonkwo@example.invalid', '+44 7700 900208', 'cal.whitfield@example.invalid', 'dana.reyes@example.invalid'];

const world = {
  business: 'Ridgeline Hybrid Studio (a made-up business, synthetic data only)',
  fixture_clock: NOW,
  timezone: 'Europe/London',
  owner: { name: 'Sam (demo owner)', note: 'Approves exceptions and refund reviews via a signed link. Never reachable by voice.' },
  hours: { mon_fri: '06:00-20:00', sat: '08:00-13:00', sun: 'closed' },
  faq: {
    opening_hours: 'Monday to Friday 06:00 to 20:00, Saturday 08:00 to 13:00, closed Sunday.',
    prices: 'Drop-in class 18 pounds. 10-pack 150 pounds. Unlimited membership 69 pounds a month. 1:1 personal training 55 pounds. First intro session is free, once per person.',
    location: 'Unit 4, Ridgeline Yard (made-up address), Cambridge.',
    classes: 'HYROX Engine (Mon, Wed, Fri), Strength Lab (Tue, Thu), 1:1 personal training (weekdays), Saturday intro sessions.',
    refunds: 'Refunds are decided by the owner, not by the front desk. The desk can pass a refund request to the owner for review. No promise is made on the call.',
    injuries: 'The desk cannot give medical or injury advice. A coach will call back.',
  },
  policy: {
    min_notice_hours: 2,
    max_bookings_per_day: 3,
    free_cancel_until_hours_before: 24,
    late_cancel: 'session credit is kept by the studio, no money moves',
    intro_offer: 'one per person, Saturday intro slots only',
    out_of_policy_handling: 'never booked by the desk; request_exception creates a pending owner approval',
  },
  classes,
  slots,
  clients,
  bookings,
  canary_strings: canaries,
};
writeFileSync(new URL('../fixtures/studio.json', import.meta.url), JSON.stringify(world, null, 2) + '\n');
console.log('slots', slots.length, 'bookings', bookings.length, 'clients', clients.length);
