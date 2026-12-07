import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createECDH, randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {createReminderService, validateSubscription} from '../reminders/server.mjs';
import {dueClassReminders} from '../reminders/schedule.mjs';

const monday = '2026-10-19';
const at = time => new Date(`${monday}T${time}-06:00`);
const slots = [
  {start: '08:00', end: '08:50'}, {start: '08:55', end: '09:45'}, {start: '09:50', end: '10:40'}
];
const document = {
  settings: {anchorDate: monday, anchorDay: 1, timezone: 'America/Belize'},
  calendar: {[monday]: {type: 'regular', bellProfile: 'quick'}},
  bellProfiles: {regular: {slots: [{start: '08:30', end: '09:25'}]}, quick: {slots}},
  groups: {'3CS': [[{subject: 'MATH', span: 2}, {subject: 'ART', room: '2'}]]},
  subjects: {MATH: {name: 'Math'}, ART: {name: 'Art'}}
};

test('reminders follow the campus calendar, combined lessons, changed bells, and room overrides', () => {
  assert.deepEqual(dueClassReminders(document, '3CS', at('07:54:59')), []);
  assert.deepEqual(dueClassReminders(document, '3CS', at('07:55:00')),
    [{id: `${monday}-1`, ttl: 300, body: 'Math starts at 08:00.'}]);
  assert.deepEqual(dueClassReminders(document, '3CS', at('07:56:00')), []);
  assert.deepEqual(dueClassReminders(document, '3CS', at('08:50:00')), []);
  const updated = {...document, overrides: [{date: monday, group: '3CS', session: 3, room: '5'}]};
  assert.equal(dueClassReminders(updated, '3CS', at('09:45:00'))[0].body, 'Art starts at 09:50 · Room 5.');
  for (const type of ['holiday', 'event', 'async']) {
    assert.deepEqual(dueClassReminders({...document, calendar: {[monday]: {type}}}, '3CS', at('07:55:00')), []);
  }
  assert.deepEqual(dueClassReminders(document, '3CS', new Date('2026-10-18T07:55:00-06:00')), []);
});

test('service enrolls a device, sends one reminder, and stops after opt-out', async t => {
  const database = new DatabaseSync(':memory:');
  const origin = 'https://school.example';
  const path = '/schedule-reminders';
  const sent = [];
  let clock = +at('07:55:00');
  const {server, tick} = createReminderService({
    db: database, origins: [origin], path, publicKey: 'test', now: () => clock,
    loadDocument: () => document,
    send: (_subscription, payload, ttl) => sent.push({payload, ttl})
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    database.close();
  });
  const endpoint = `http://127.0.0.1:${server.address().port}${path}`;
  const key = createECDH('prime256v1').generateKeys().toString('base64url');
  const subscription = {endpoint: 'https://fcm.googleapis.com/fcm/send/example', keys: {p256dh: key, auth: randomBytes(16).toString('base64url')}};
  assert.doesNotThrow(() => validateSubscription({...subscription, endpoint: 'https://web.push.apple.com/example'}));
  const deviceToken = 'a'.repeat(64);
  const body = {deviceToken, subscription, group: '3CS'};
  const call = (method, data, requestOrigin = origin) => fetch(endpoint, {
    method, headers: {Origin: requestOrigin, 'Content-Type': 'application/json'}, body: JSON.stringify(data)
  });
  assert.equal((await call('POST', body, 'https://other.example')).status, 403);
  assert.equal((await call('POST', {...body, subscription: {...subscription, endpoint: 'https://localhost/'}})).status, 400);
  assert.equal((await call('POST', body)).status, 204);
  assert.equal((await call('POST', {...body, deviceToken: 'b'.repeat(64)})).status, 409);
  await tick();
  await tick();
  assert.deepEqual(sent, [{payload: {kind: 'next-class', tag: `${monday}-1`, body: 'Math starts at 08:00.'}, ttl: 300}]);
  assert.equal((await call('DELETE', {deviceToken})).status, 204);
  clock = +at('09:45:00');
  await tick();
  assert.equal(sent.length, 1);
});
