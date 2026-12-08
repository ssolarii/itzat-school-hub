import {leadTimes, reminderPreferences} from './reminder-preferences.js';
import {isAppleMobile} from './app-install.js';

const labels = {classStart: 'Before class starts', classEnd: 'Before class ends', announcements: 'School and class announcements', updates: 'ISA Updates and developer posts'};
const minutesSelect = (id, label) => `<select name="${id}" aria-label="${label}">${leadTimes.map(minutes =>
  `<option value="${minutes}">${minutes} min</option>`).join('')}</select>`;
const subtitles = {announcements:'Bell changes, schedule notices, and class reminders',
  updates:'Google Classroom posts, Q+A decisions, and app updates'};

export function classRemindersView() {
  return `<section class="section" data-class-reminders>
    <h3>Notifications</h3>
    <p id="reminder-scope" data-reminder-scope></p>
    <div class="reminder-permission">
      <span class="schedule-status-pill" data-reminder-permission></span>
      <p data-reminder-explanation></p>
      <button type="button" class="button primary" data-reminder-toggle hidden></button>
    </div>
    <form data-reminder-preferences aria-describedby="reminder-scope" hidden>
      <fieldset aria-label="Notification preferences">
        ${Object.entries(labels).map(([id, label]) => `<div class="reminder-choice">
          <label><input type="checkbox" name="${id}"><span>${label}${subtitles[id]?`<small class="subtle" data-reminder-detail="${id}">${subtitles[id]}</small>`:''}</span></label>
          ${id === 'classStart' ? minutesSelect('startMinutes', 'Minutes before class starts')
            : id === 'classEnd' ? minutesSelect('endMinutes', 'Minutes before class ends') : ''}
        </div>`).join('')}
      </fieldset>
    </form>
    <p role="status" data-reminder-status></p>
  </section>`;
}

export function bindClassReminders({root, url, storage, preferences}) {
  const storageKey = 'isa.class-reminders.v1';
  const needsHomeScreen = isAppleMobile() && navigator.standalone !== true
    && !window.matchMedia('(display-mode: standalone)').matches;
  let saved;
  try { saved = JSON.parse(storage.getItem(storageKey)); } catch {}
  let draft;
  const {audience: initialAudience} = preferences();
  try {
    draft = reminderPreferences(saved?.preferences ?? (initialAudience === 'student' ? null : {classStart:false, announcements:true}));
  } catch {
    draft = reminderPreferences();
    if (saved) delete saved.preferences;
  }
  const draftKey = 'isa.class-reminders.pending.v1';
  let pending = false, timer;
  try {
    const stored = storage.getItem(draftKey);
    if (stored) { draft = reminderPreferences(JSON.parse(stored)); pending = true; }
  } catch {}
  let registration, publicKey, loading, busy = false, message = '';
  let lastCheck = 0, lastPreference;

  function save(value) {
    if (!storage.setItem(storageKey, JSON.stringify(value))) {
      throw Error('This device could not save your reminder settings.');
    }
    saved = value;
  }

  async function call(method, body) {
    const response = await fetch(url, {
      method, redirect: 'error', signal: AbortSignal.timeout(10_000),
      ...(body && {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
    });
    if (!response.ok) {
      throw Error(response.status === 400 ? 'The reminder service could not use this class or device.'
        : 'Could not reach the reminder service. Try again in a moment.');
    }
    return response;
  }

  function updateView() {
    const panel = root.querySelector('[data-class-reminders]');
    if (!panel) return;
    const button = panel.querySelector('[data-reminder-toggle]');
    const {audience, group} = preferences();
    const permission = globalThis.Notification?.permission;
    const blocked = permission === 'denied';
    const enabled = Boolean(saved?.group) && permission === 'granted';
    const form = panel.querySelector('[data-reminder-preferences]');
    form.hidden = false;
    form.querySelector('fieldset').disabled = busy;
    panel.querySelector('[data-reminder-scope]').textContent = group === 'school'
      ? 'Choose which schoolwide notifications you want.' : `Choose the notifications you want for ${group}.`;
    panel.querySelector('[data-reminder-detail="announcements"]').textContent =
      `Bell changes, schedule notices, and ${group === 'school' ? 'schoolwide' : group} reminders`;
    panel.querySelector('[data-reminder-permission]').textContent = blocked ? 'Blocked in browser settings'
      : enabled ? 'Enabled' : permission === 'granted' ? 'Off' : 'Permission needed';
    panel.querySelector('[data-reminder-explanation]').textContent = blocked
      ? 'Allow notifications in your browser settings to receive alerts.'
      : enabled ? (saved.group === 'school' ? 'Schoolwide notifications are on.' : `Notifications are on for ${saved.group}.`)
      : needsHomeScreen ? 'Open Schedule Assistant from your Home Screen to enable push notifications.'
      : !('PushManager' in window) ? 'This browser does not support push notifications.'
      : permission === 'granted' ? 'Push notifications are off for this device.'
      : 'Push notifications are off. Enable them to open your browser’s permission prompt.';
    for (const [key, value] of Object.entries(draft)) {
      const control = form.elements[key];
      if (typeof value === 'boolean') control.checked = value;
      else control.value = value;
    }
    form.elements.startMinutes.hidden = form.elements.startMinutes.disabled = !draft.classStart;
    form.elements.endMinutes.hidden = form.elements.endMinutes.disabled = !draft.classEnd;
    form.elements.classStart.closest('.reminder-choice').hidden = audience === 'teacher';
    form.elements.classEnd.closest('.reminder-choice').hidden = audience === 'teacher';
    button.hidden = !saved?.group && (!registration || blocked);
    button.disabled = busy;
    button.classList.toggle('primary', !saved?.group);
    button.classList.toggle('secondary', Boolean(saved?.group));
    button.textContent = saved?.group ? 'Turn off notifications' : 'Enable notifications';
    panel.querySelector('[data-reminder-status]').textContent = message || (pending ? 'Changes will save automatically.' : '');
  }

  async function prepare() {
    if (registration || loading || needsHomeScreen || !('PushManager' in window) || !navigator.serviceWorker) return;
    loading = true;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg?.active) return;
      const response = await call('GET');
      ({publicKey} = await response.json());
      if (!/^[A-Za-z0-9_-]{87}$/.test(publicKey)) throw Error('Invalid reminder service key');
      registration = reg;
      if (message === 'The reminder service is unavailable. Reopen Settings to try again.') message = '';
    } catch {
      message = 'The reminder service is unavailable. Reopen Settings to try again.';
    } finally {
      loading = false;
      updateView();
    }
  }

  async function refresh() {
    if (!url) return;
    const {audience, group} = preferences();
    updateView();
    if (root.querySelector('[data-class-reminders]')) await prepare();
    if (!saved?.group || (saved.audience || 'student') !== audience || busy || !navigator.onLine
      || (group === lastPreference && Date.now() - lastCheck < 300_000)) return;
    lastPreference = group;
    lastCheck = Date.now();
    busy = true;
    updateView();
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const subscription = await reg?.pushManager.getSubscription();
      if (!subscription) {
        await call('DELETE', {deviceToken: saved.deviceToken});
        save({deviceToken: saved.deviceToken, preferences: saved.preferences});
        message = 'Turn on notifications again to reconnect this device.';
        return;
      }
      await call('POST', {deviceToken: saved.deviceToken, subscription, group, audience});
      if (saved.group !== group) save({...saved, group});
      message = '';
    } catch {
      message = `Could not update reminders. The service may still be set to ${saved.group}.`;
    } finally {
      busy = false;
      updateView();
    }
  }

  root.addEventListener('change', event => {
    const input = event.target;
    if (!input.form?.matches('[data-reminder-preferences]') || !Object.hasOwn(draft, input.name)) return;
    draft = reminderPreferences({...draft, [input.name]: input.type === 'checkbox' ? input.checked : Number(input.value)});
    pending = true;
    storage.setItem(draftKey, JSON.stringify(draft));
    message = '';
    queueSave();
    updateView();
  });

  function queueSave(delay = 5000) {
    clearTimeout(timer);
    timer = setTimeout(() => void saveDraft(), delay);
  }

  function clearDraft() {
    clearTimeout(timer);
    pending = false;
    storage.setItem(draftKey, '');
  }

  async function saveDraft() {
    if (!pending) return;
    if (busy) return queueSave(250);
    if (!saved?.group) {
      try {
        save({...saved, preferences: draft});
        clearDraft();
        message = 'Notification preferences saved on this device.';
      } catch (error) { message = error.message; }
      updateView();
      return;
    }
    if (!navigator.onLine) {
      message = 'Notification preferences will sync when you’re back online.';
      updateView();
      return;
    }
    busy = true;
    updateView();
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const subscription = await reg?.pushManager.getSubscription();
      if (!subscription) throw Error('Turn notifications off and back on to reconnect this device.');
      const {group, audience} = preferences();
      await call('POST', {deviceToken: saved.deviceToken, subscription, group, audience, preferences: draft});
      save({...saved, group, audience, preferences: draft});
      clearDraft();
      message = 'Notification settings saved.';
    } catch (error) {
      message = error.message;
    } finally {
      busy = false;
      updateView();
    }
  }

  root.addEventListener('submit', event => { if (event.target.matches('[data-reminder-preferences]')) event.preventDefault(); });
  root.addEventListener('click', async event => {
    if (!event.target.closest('[data-reminder-toggle]') || busy || !url) return;
    busy = true;
    updateView();
    try {
      const {group, audience} = preferences();
      if (saved?.group) {
        await call('DELETE', {deviceToken: saved.deviceToken});
        save({deviceToken: saved.deviceToken, preferences: draft});
        clearDraft();
        message = 'Notifications are off.';
        await navigator.serviceWorker?.getRegistration().then(async reg => {
          const subscription = await reg?.pushManager.getSubscription();
          await subscription?.unsubscribe();
        }).catch(() => {}); // The server has already removed this device.
      } else if (registration && audience) {
        if (!saved?.deviceToken) {
          const deviceToken = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
          save({deviceToken});
        }
        const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), b => b.charCodeAt(0));
        const subscription = await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
        await call('POST', {deviceToken: saved.deviceToken, subscription, group, audience, preferences: draft});
        save({...saved, group, audience, preferences: draft});
        clearDraft();
        lastPreference = group;
        lastCheck = Date.now();
        message = '';
      }
    } catch (error) {
      message = error.name === 'NotAllowedError' ? 'Allow notifications in your device settings and try again.' : error.message;
    } finally {
      busy = false;
      updateView();
    }
  });

  if (pending) queueSave();
  window.addEventListener('online', () => { lastCheck = 0; if (pending) queueSave(0); void refresh(); });
  navigator.serviceWorker?.addEventListener('controllerchange', () => { void refresh(); });
  return refresh;
}
