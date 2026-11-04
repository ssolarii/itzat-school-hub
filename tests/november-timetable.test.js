import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cycleDayFor, getLessons } from '../src/schedule.js';

const data = JSON.parse(readFileSync(new URL('../school-data.json', import.meta.url), 'utf8'));
const groups = JSON.parse(readFileSync(new URL('../schoolwide-schedules.json', import.meta.url), 'utf8'));

test('November 4 timetable is the shared offline source and starts on Day 1', () => {
  assert.deepEqual(data.groups, groups);
  assert.equal(cycleDayFor('2026-11-04', data), 1);
  assert.deepEqual(getLessons('2026-11-04', '1A', data).map(l => l.subject), ['BS', 'QR', 'SIL', 'LA', 'SDP', 'M']);
  assert.deepEqual(getLessons('2026-11-04', '3CS', data).map(l => l.subject), ['FA', 'Span', 'LA', 'S&T', 'S&T', 'BS']);
  assert.deepEqual(getLessons('2026-11-04', '4HST', data).map(l => l.subject), ['DA&M', 'LA', 'QR', 'CAP', 'FA', 'BS']);
});

test('the published asynchronous-day notice is reflected in the calendar', () => {
  for (const date of ['2026-11-05', '2026-11-06']) {
    assert.equal(data.calendar[date]?.type, 'async');
    assert.deepEqual(getLessons(date, '3CS', data), []);
  }
  assert.equal(cycleDayFor('2026-11-09', data), 4);
});
