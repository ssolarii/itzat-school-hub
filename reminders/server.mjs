import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {validateSnapshot} from '../src/repository.js';
import {reminderPreferences} from '../src/reminder-preferences.js';
import {dueClassReminders} from './schedule.mjs';

const MAX_DEVICES = 1000;
const DAY = 86_400_000;
const tokenPattern = /^[a-f0-9]{64}$/;
const base64url = /^[A-Za-z0-9_-]+$/;
const websiteNotice = notice => notice.classroomUrl || notice.author === 'ISA Updates (Google Classroom)';

function duePublicUpdates(document, posts, device, preferences, now) {
  const events = [];
  function add(kind, item, published, after) {
    if (!item.id || typeof item.title !== 'string' || !(published >= after && published <= now)) return;
    const ttl = Math.floor((published + DAY - now) / 1000);
    if (ttl <= 0) return;
    const id = kind + '-' + createHash('sha256').update(String(item.id)).digest('hex').slice(0, 16);
    events.push({id, kind, body: item.title, ttl, minimumTtl: 0});
  }
  for (const notice of document.announcements || []) {
    if (!notice.approved || (notice.audience !== 'school' && notice.audience !== device.class_group)
      || (notice.expiresAt && Date.parse(notice.expiresAt) <= now)) continue;
    const kind = websiteNotice(notice) ? 'updates' : 'announcements';
    if (preferences[kind]) add(kind, notice, Date.parse(notice.publishedAt), preferences[kind + 'Since']);
  }
  if (preferences.updates) {
    for (const post of posts) {
      if (post.status === 'approved' && ['announcement', 'poll'].includes(post.kind)
        && ['all', preferences.audience].includes(post.target)) {
        add('updates', post, post.visibleSince, preferences.updatesSince);
      }
    }
  }
  return events;
}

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

export function createReminderService({db, origins, path, publicKey, loadDocument, loadUpdates = async () => [], send, now = Date.now}) {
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
    CREATE TABLE IF NOT EXISTS device_preferences (
      device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
      preferences TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS seen_updates (id TEXT PRIMARY KEY, visible_since INTEGER NOT NULL);
  `);
  const select = db.prepare(`SELECT d.id, d.endpoint, d.subscription, d.class_group, p.preferences FROM devices d
    LEFT JOIN device_preferences p ON p.device_id=d.id`);
  const existing = db.prepare('SELECT id FROM devices WHERE endpoint = ?');
  const find = db.prepare(`SELECT d.endpoint, d.class_group, p.preferences FROM devices d
    LEFT JOIN device_preferences p ON p.device_id=d.id WHERE d.id=?`);
  const recent = db.prepare('SELECT count(*) AS count FROM devices WHERE created > ?');
  const count = db.prepare('SELECT count(*) AS count FROM devices');
  const save = db.prepare(`INSERT INTO devices (id, endpoint, subscription, class_group, created)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET endpoint=excluded.endpoint,
    subscription=excluded.subscription, class_group=excluded.class_group`);
  const savePreferences = db.prepare(`INSERT INTO device_preferences VALUES (?, ?) ON CONFLICT(device_id)
    DO UPDATE SET preferences=excluded.preferences`);
  const erase = db.prepare('DELETE FROM devices WHERE id = ?');
  const expireEndpoint = db.prepare('DELETE FROM devices WHERE id = ? AND endpoint = ?');
  const claim = db.prepare('INSERT OR IGNORE INTO sent VALUES (?, ?, ?)');
  const release = db.prepare('DELETE FROM sent WHERE device_id = ? AND event = ?');
  const purge = db.prepare('DELETE FROM sent WHERE created < ?');
  const seen = db.prepare('SELECT visible_since FROM seen_updates WHERE id = ?');
  const markSeen = db.prepare('INSERT OR IGNORE INTO seen_updates VALUES (?, ?)');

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
  let posts = [], updatesCheckedAt = -Infinity, updatesLoading;
  let seenBefore = db.prepare('SELECT EXISTS(SELECT 1 FROM seen_updates) AS initialized').get().initialized;
  async function getUpdates() {
    if (now() - updatesCheckedAt < 30_000) return posts;
    if (!updatesLoading) {
      updatesLoading = Promise.resolve().then(loadUpdates).then(rows => {
        const at = now();
        posts = rows.filter(post => typeof post.id === 'string' && Number.isFinite(Date.parse(post.created_at)))
          .map(post => {
            markSeen.run(post.id, seenBefore ? at : Date.parse(post.created_at));
            return {...post, visibleSince: seen.get(post.id).visible_since};
          });
        seenBefore ||= posts.length > 0;
        updatesCheckedAt = at;
        return posts;
      }).finally(() => { updatesLoading = undefined; });
    }
    return updatesLoading;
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

    let body, subscription, requested;
    try {
      body = await readBody(request);
      if (typeof body?.deviceToken !== 'string' || !tokenPattern.test(body.deviceToken)) return reply(400);
      if (request.method === 'POST') {
        subscription = validateSubscription(body.subscription);
        if (body.preferences !== undefined) requested = reminderPreferences(body.preferences);
      }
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
      const {group, audience = 'student'} = body;
      if (!['student', 'parent', 'teacher'].includes(audience) || typeof group !== 'string'
        || (audience === 'teacher' ? group !== 'school' : !Object.hasOwn(document.groups, group) || document.archivedGroups?.includes(group))) {
        return reply(400, {error: 'Choose an active class.'});
      }
      if (requested?.updates && !JSON.parse(find.get(id)?.preferences || '{}').updates) await getUpdates();
      const owner = existing.get(subscription.endpoint);
      if (owner && owner.id !== id) return reply(409);
      const previous = find.get(id);
      if (!previous && (count.get().count >= MAX_DEVICES || recent.get(now() - 60_000).count >= 60)) return reply(429);
      const old = JSON.parse(previous?.preferences || '{}');
      const at = now();
      const sameAudience = (old.audience || 'student') === audience;
      db.exec('BEGIN');
      try {
        save.run(id, subscription.endpoint, JSON.stringify(subscription), group, at);
        if (requested) savePreferences.run(id, JSON.stringify({...requested, audience,
          announcementsSince: sameAudience && old.announcements && previous?.class_group === group ? old.announcementsSince : at,
          updatesSince: sameAudience && old.updates ? old.updatesSince : at
        }));
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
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
      const devices = rows.map(row => {
        const stored = JSON.parse(row.preferences || '{}');
        return {row, preferences: {...reminderPreferences(stored), audience: stored.audience || 'student',
          announcementsSince: stored.announcementsSince ?? row.created, updatesSince: stored.updatesSince ?? row.created}};
      });
      const updates = devices.some(({preferences}) => preferences.updates)
        ? await getUpdates().catch(() => []) : [];
      const at = now();
      purge.run(at - 2 * DAY);
      const due = new Map();
      const deliveries = devices.flatMap(({row, preferences}) => {
        const group = row.class_group;
        if (group !== 'school' && (!Object.hasOwn(document.groups, group) || document.archivedGroups?.includes(group))) return [];
        const key = JSON.stringify([group, preferences.classStart, preferences.startMinutes, preferences.classEnd, preferences.endMinutes]);
        if (!due.has(key)) due.set(key, dueClassReminders(document, group, new Date(at), preferences));
        return [...due.get(key), ...duePublicUpdates(document, updates, row, preferences, at)].map(event => ({row, event}));
      });
      for (let offset = 0; offset < deliveries.length; offset += 32) {
        await Promise.all(deliveries.slice(offset, offset + 32).map(async ({row, event}) => {
          const ttl = event.ttl - Math.ceil((now() - at) / 1000);
          const current = find.get(row.id);
          if (ttl <= event.minimumTtl || current?.endpoint !== row.endpoint || current?.class_group !== row.class_group
            || current?.preferences !== row.preferences) return;
          if (!claim.run(row.id, event.id, at).changes) return;
          try {
            await send(JSON.parse(row.subscription), {kind: event.kind, body: event.body, tag: event.id}, ttl);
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
    async loadUpdates() {
      const response = await fetch(new URL('/rest/v1/rpc/public_updates_feed', url), {
        headers: {apikey: publishableKey}, redirect: 'error', signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw new Error('ISA Updates feed unavailable');
      return response.json();
    },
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
