import test from 'node:test';
import assert from 'node:assert/strict';
import {session} from '../src/calendar.mjs';
import {etMs} from './fake.mjs';

const at = (date, clock, off) => session(etMs(date, clock, off));

test('weekend and holidays are closed; the night before a trading day is off-hours', () => {
  assert.equal(at('2026-11-28', '12:00', -5).state, 'closed'); // Saturday
  assert.match(at('2026-11-28', '12:00', -5).why, /Saturday/);
  const tg = at('2026-11-26', '12:00', -5); // Thanksgiving Day
  assert.equal(tg.state, 'closed'); assert.match(tg.why, /Thanksgiving Day/);
  assert.equal(at('2026-11-29', '21:00', -5).state, 'off-hours'); // Sunday evening before Monday
  assert.equal(at('2026-11-29', '19:59', -5).state, 'closed');
  assert.equal(at('2026-11-30', '03:00', -5).state, 'off-hours'); // Monday before the early session
  assert.equal(at('2026-11-25', '21:00', -5).state, 'closed', 'the night before Thanksgiving leads into no session');
});

test("the early-close day (Fri Nov 27, 2026): core until 1:00 p.m., late until 5:00 p.m., then closed into the weekend", () => {
  const noon = at('2026-11-27', '12:00', -5);
  assert.equal(noon.state, 'regular'); assert.equal(noon.halfDay, true);
  assert.equal(at('2026-11-27', '13:00', -5).state, 'extended');
  assert.equal(at('2026-11-27', '16:59', -5).state, 'extended');
  const night = at('2026-11-27', '23:22', -5);
  assert.equal(night.state, 'closed'); assert.equal(night.nextRegularOpen, '2026-11-30 09:30 ET');
  assert.equal(at('2026-12-24', '21:00', -5).state, 'closed', 'Christmas Eve night: Christmas is next');
  assert.equal(at('2026-12-24', '12:59', -5).state, 'regular');
  assert.equal(at('2026-12-24', '13:01', -5).state, 'extended');
});

test('a normal day: early 4:00, core 9:30-16:00, late until 20:00', () => {
  assert.equal(at('2026-12-01', '03:59', -5).state, 'off-hours');
  assert.equal(at('2026-12-01', '04:00', -5).state, 'extended');
  assert.equal(at('2026-12-01', '09:29', -5).state, 'extended');
  assert.equal(at('2026-12-01', '09:30', -5).state, 'regular');
  assert.equal(at('2026-12-01', '15:59', -5).state, 'regular');
  assert.equal(at('2026-12-01', '16:00', -5).state, 'extended');
  assert.equal(at('2026-12-01', '20:00', -5).state, 'off-hours');
  assert.equal(at('2026-12-04', '20:00', -5).state, 'closed', 'Friday night leads into the weekend');
});

test('both DST boundaries map to the right Eastern session', () => {
  // DST starts Sun Mar 8, 2026: 13:35Z is 08:35 EST on Fri Mar 6 and 09:35 EDT on Mon Mar 9.
  assert.equal(session(Date.parse('2026-03-06T13:35:00Z')).state, 'extended');
  assert.equal(session(Date.parse('2026-03-09T13:35:00Z')).state, 'regular');
  // DST ends Sun Nov 1, 2026: 13:35Z is 09:35 EDT on Fri Oct 30 and 08:35 EST on Mon Nov 2.
  assert.equal(session(Date.parse('2026-10-30T13:35:00Z')).state, 'regular');
  assert.equal(session(Date.parse('2026-11-02T13:35:00Z')).state, 'extended');
  assert.equal(session(Date.parse('2026-11-02T14:35:00Z')).state, 'regular');
});

test('outside the 2026-2028 table: unknown, never guessed', () => {
  assert.equal(at('2029-01-02', '12:00', -5).state, 'unknown');
  assert.equal(at('2025-12-31', '12:00', -5).state, 'unknown');
  assert.equal(at('2028-07-03', '12:59', -4).state, 'regular'); // the 2028 early close
  assert.equal(at('2028-07-03', '13:01', -4).state, 'extended');
  assert.equal(at('2028-07-04', '12:00', -4).state, 'closed');
});
