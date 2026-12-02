import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cycleDayFor, getLessons } from '../src/schedule.js';

const data = JSON.parse(readFileSync(new URL('../school-data.json', import.meta.url), 'utf8'));
const groups = JSON.parse(readFileSync(new URL('../schoolwide-schedules.json', import.meta.url), 'utf8'));

test('the offline timetable follows the Classroom corrections and current cycle anchor', () => {
  const originalCycle={...data,settings:{...data.settings,anchorDate:'2026-11-04',anchorDay:1}};
  assert.equal(cycleDayFor('2026-12-01', data), 2);
  assert.equal(cycleDayFor('2027-01-04', data), 3);
  assert.deepEqual(data.groups, groups);
  assert.equal(cycleDayFor('2026-11-04', originalCycle), 1);
  assert.deepEqual(getLessons('2026-11-04', '1A', originalCycle).map(l => l.subject), ['BS', 'QR', 'SIL', 'LA', 'SDP', 'M']);
  assert.deepEqual(getLessons('2026-11-04', '3CS', originalCycle).map(l => l.subject), ['FA', 'Span', 'LA', 'S&T', 'S&T', 'BS']);
  assert.deepEqual(getLessons('2026-11-04', '4HST', originalCycle).map(l => l.subject), ['DA&M', 'LA', 'QR', 'I', 'FA', 'BS']);
  assert.deepEqual(groups['2B'][4].slice(0, 2), [{ subject: 'Span', room: null }, { subject: 'SIL', room: 'D5' }]);
  assert.deepEqual(groups['2B'][5][0], { subject: 'LA', room: 'D6' });
  assert.equal(groups['3EM'][1][5].subject, 'LA');
  assert.equal(groups['3EM'][2][5].subject, 'DA&M');
  assert.equal(groups['4EM'][4][5].subject, 'LS');
  assert.equal(groups['4EM'][5][3].subject, 'PE');
  assert.deepEqual(groups['4EM'][6].slice(2).map(l => l.subject), ['I', 'I']);
});

test('the published asynchronous-day notice is reflected in the calendar', () => {
  for (const date of ['2026-11-05', '2026-11-06']) {
    assert.equal(data.calendar[date]?.type, 'async');
    assert.deepEqual(getLessons(date, '3CS', data), []);
  }
  assert.equal(cycleDayFor('2026-11-09', data), 1);
});
