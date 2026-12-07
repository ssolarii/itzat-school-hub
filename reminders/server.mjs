import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {validateSnapshot} from '../src/repository.js';
import {dueClassReminders} from './schedule.mjs';

const MAX_DEVICES = 1000;
const DAY = 86_400_000;
const tokenPattern = /^[a-f0-9]{64}$/;
const base64url = /^[A-Za-z0-9_-]+$/;

export function validateSubscription(subscription) {
  const {endpoint, keys} = subscription ?? {};
  if (typeof endpoint !== 'string' || endpoint.length > 2048) throw new Error('Invalid push endpoint');
  const url = new URL(endpoint);
  const apple = url.hostname === 'web.push.apple.com' || /^[a-z0-9-]+\.push\.apple\.com$/.test(url.hostname);
  const google = url.hostname === 'fcm.googleapis.com' && url.pathname.startsWith('/fcm/send/');
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || url.search || !(apple || google)) {
    throw new Error('Unsupported push endpoint');
  }
  const {p256dh, auth} = keys ?? {};
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || !base64url.test(p256dh) || !base64url.test(auth)
    || p256dh.length !== 87 || auth.length !== 22 || Buffer.from(p256dh, 'base64url')[0] !== 4) {
    throw new Error('Invalid push subscription keys');
  }
  return {endpoint: url.href, keys: {p256dh, auth}};
}

async function readBody(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) throw new Error('Expected JSON');
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString();
    if (body.length > 4096) throw new Error('Request too large');
  }
  return JSON.parse(body);
}

export function createReminderService({db, origins, path, publicKey, loadDocument, send, now = Date.now}) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY, endpoint TEXT NOT NULL UNIQUE, subscription TEXT NOT NULL,
      class_group TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sent (
      device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      event TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (device_id, event)
    );
  `);
  const select = db.prepare('SELECT id, endpoint, subscription, class_group FROM devices');
  const existing = db.prepare('SELECT id FROM devices WHERE endpoint = ?');
  const find = db.prepare('SELECT endpoint, class_group FROM devices WHERE id = ?');
  const recent = db.prepare('SELECT count(*) AS count FROM devices WHERE created > ?');
  const count = db.prepare('SELECT count(*) AS count FROM devices');
  const save = db.prepare(`INSERT INTO devices VALUES (?, ?, ?, ?, ?) ON CONFLICT(id)
    DO UPDATE SET endpoint=excluded.endpoint, subscription=excluded.subscription, class_group=excluded.class_group`);
  const erase = db.prepare('DELETE FROM devices WHERE id = ?');
  const expireEndpoint = db.prepare('DELETE FROM devices WHERE id = ? AND endpoint = ?');
  const claim = db.prepare('INSERT OR IGNORE INTO sent VALUES (?, ?, ?)');
  const release = db.prepare('DELETE FROM sent WHERE device_id = ? AND event = ?');
  const purge = db.prepare('DELETE FROM sent WHERE created < ?');

  let publication;
  let checkedAt = -Infinity;
  let loading;
  async function getDocument() {
    if (now() - checkedAt < 20_000) return publication;
    if (!loading) {
      loading = Promise.resolve().then(loadDocument).then(document => {
        checkedAt = now();
        publication = document;
        return publication;
      }).finally(() => { loading = undefined; });
    }
    return loading;
  }

  const server = createServer({requestTimeout: 10_000, headersTimeout: 5000}, async (request, response) => {
    function reply(status, body) {
      response.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
      response.end(body === undefined ? undefined : JSON.stringify(body));
    }
    if (request.url !== path) return reply(404);
    const origin = request.headers.origin;
    if (!origins.includes(origin)) return reply(403);
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
    if (request.method === 'OPTIONS') {
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      return reply(204);
    }
    if (request.method === 'GET') return reply(200, {publicKey});
    if (!['POST', 'DELETE'].includes(request.method)) return reply(405);

    let body, subscription;
    try {
      body = await readBody(request);
      if (typeof body?.deviceToken !== 'string' || !tokenPattern.test(body.deviceToken)) return reply(400);
      if (request.method === 'POST') subscription = validateSubscription(body.subscription);
    } catch {
      return reply(400);
    }
    const id = createHash('sha256').update(body.deviceToken).digest('hex');
    if (request.method === 'DELETE') {
      erase.run(id);
      return reply(204);
    }

    try {
      const document = await getDocument();
      const {group} = body;
      if (typeof group !== 'string' || !Object.hasOwn(document.groups, group) || document.archivedGroups?.includes(group)) {
        return reply(400, {error: 'Choose an active class.'});
      }
      const owner = existing.get(subscription.endpoint);
      if (owner && owner.id !== id) return reply(409);
      if (!find.get(id) && (count.get().count >= MAX_DEVICES || recent.get(now() - 60_000).count >= 60)) return reply(429);
      save.run(id, subscription.endpoint, JSON.stringify(subscription), group, now());
      return reply(204);
    } catch {
      return reply(503, {error: 'The reminder service could not save your settings.'});
    }
  });

  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      const rows = select.all();
      if (!rows.length) return;
      const document = await getDocument();
      const at = now();
      purge.run(at - 2 * DAY);
      const due = new Map([...new Set(rows.map(row => row.class_group))].map(group =>
        [group, dueClassReminders(document, group, new Date(at))]));
      const deliveries = rows.flatMap(row => due.get(row.class_group).map(event => ({row, event})));
      for (let offset = 0; offset < deliveries.length; offset += 32) {
        await Promise.all(deliveries.slice(offset, offset + 32).map(async ({row, event}) => {
          const ttl = event.ttl - Math.ceil((now() - at) / 1000);
          const current = find.get(row.id);
          if (ttl <= 240 || current?.endpoint !== row.endpoint || current?.class_group !== row.class_group) return;
          if (!claim.run(row.id, event.id, at).changes) return;
          try {
            await send(JSON.parse(row.subscription), {kind: 'next-class', body: event.body, tag: event.id}, ttl);
          } catch (error) {
            if ([404, 410].includes(error.statusCode)) expireEndpoint.run(row.id, row.endpoint);
            else if ([429, 503].includes(error.statusCode)) release.run(row.id, event.id);
            else console.error('Push delivery failed', error.statusCode || error.code || 'unknown');
          }
        }));
      }
    } finally {
      running = false;
    }
  }
  return {server, tick};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const webPush = await import('web-push');
  process.umask(0o077);
  const {url, publishableKey} = JSON.parse(readFileSync(new URL('../school-config.json', import.meta.url), 'utf8'));
  const {publicKey, privateKey} = JSON.parse(readFileSync(process.env.ISA_PUSH_KEYS, 'utf8'));
  const origins = process.env.ISA_PUSH_ORIGINS.split(',').map(origin => new URL(origin.trim()).origin);
  const site = new URL(origins[0]);
  webPush.setVapidDetails(process.env.ISA_PUSH_CONTACT || site.href, publicKey, privateKey);
  const published = new URL('/rest/v1/school_versions?select=revision,document,published_at&order=revision.desc&limit=1', url);
  let snapshot;
  const app = createReminderService({
    db: new DatabaseSync(process.env.ISA_PUSH_DB),
    origins,
    path: process.env.ISA_PUSH_PATH || '/schedule-reminders',
    publicKey,
    async loadDocument() {
      if (snapshot) published.searchParams.set('revision', `gt.${snapshot.revision}`);
      const response = await fetch(published, {
        headers: {apikey: publishableKey}, redirect: 'error', signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) throw new Error('Published timetable unavailable');
      const [row] = await response.json();
      if (row) snapshot = validateSnapshot({...row, publishedAt: row.published_at});
      if (!snapshot) throw new Error('Published timetable unavailable');
      return snapshot.document;
    },
    send: (subscription, payload, ttl) => webPush.sendNotification(subscription, JSON.stringify(payload), {
      TTL: ttl, urgency: 'high', topic: payload.tag, timeout: 5000
    })
  });
  const dispatch = () => app.tick().catch(() => console.error('Reminder schedule unavailable'));
  app.server.listen(Number(process.env.ISA_PUSH_PORT || 47826), '127.0.0.1', dispatch);
  setInterval(dispatch, 10_000);
}
