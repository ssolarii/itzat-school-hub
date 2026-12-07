import {leadTimes, reminderPreferences} from './reminder-preferences.js';
import {isAppleMobile} from './app-install.js';

const labels = {classStart: 'Before class starts', classEnd: 'Before class ends', announcements: 'School and class announcements', updates: 'ISA Updates and developer posts'};
const minutesSelect = (id, label) => `<label class="field">${label}<select name="${id}">${leadTimes.map(minutes =>
  `<option value="${minutes}">${minutes} min</option>`).join('')}</select></label>`;

export function classRemindersView() {
  return `<section class="section" data-class-reminders>
    <h3>Notifications</h3>
    <form data-reminder-preferences hidden>
      <fieldset>
        <legend>Notify me about</legend>
        ${Object.entries(labels).map(([id, label]) => `<div class="reminder-choice">
          <label><input type="checkbox" name="${id}"> ${label}</label>
          ${id === 'classStart' ? minutesSelect('startMinutes', 'Minutes before class starts')
            : id === 'classEnd' ? minutesSelect('endMinutes', 'Minutes before class ends') : ''}
        </div>`).join('')}
      </fieldset>
      <button type="submit" class="button secondary" data-reminder-save hidden>Save notification settings</button>
    </form>
    <button type="button" class="button primary" data-reminder-toggle hidden></button>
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
    const blocked = globalThis.Notification?.permission === 'denied';
    const form = panel.querySelector('[data-reminder-preferences]');
    form.hidden = !saved?.group && (!registration || blocked);
    form.querySelector('fieldset').disabled = busy;
    for (const [key, value] of Object.entries(draft)) {
      const control = form.elements[key];
      if (typeof value === 'boolean') control.checked = value;
      else control.value = value;
    }
    form.elements.startMinutes.disabled = !draft.classStart;
    form.elements.endMinutes.disabled = !draft.classEnd;
    form.elements.classStart.closest('.reminder-choice').hidden = audience === 'teacher';
    form.elements.classEnd.closest('.reminder-choice').hidden = audience === 'teacher';
    const saveButton = form.querySelector('[data-reminder-save]');
    saveButton.hidden = !saved?.group;
    saveButton.disabled = busy || ((saved?.audience || 'student') === audience
      && JSON.stringify(draft) === JSON.stringify(reminderPreferences(saved?.preferences)));
    button.hidden = !saved?.group && (!registration || blocked);
    button.disabled = busy;
    button.textContent = saved?.group ? 'Turn off notifications' : 'Turn on notifications';
    panel.querySelector('[data-reminder-status]').textContent = message
      || (blocked ? 'Notifications are blocked in your device settings.'
        : saved?.group ? (saved.group === 'school' ? 'Schoolwide notifications are on.' : `Notifications are on for ${saved.group}.`)
        : needsHomeScreen ? 'Add Schedule Assistant to your Home Screen and open it from its icon.'
        : !('PushManager' in window) ? 'This browser does not support class reminders.'
        : !registration ? 'Connecting to the reminder service…'
        : group === 'school' ? 'Choose which schoolwide notifications you want.' : `Choose the notifications you want for ${group}.`);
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
    message = '';
    updateView();
  });

  root.addEventListener('submit', async event => {
    if (!event.target.matches('[data-reminder-preferences]')) return;
    event.preventDefault();
    if (busy || !saved?.group) return;
    busy = true;
    updateView();
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const subscription = await reg?.pushManager.getSubscription();
      if (!subscription) throw Error('Turn notifications off and back on to reconnect this device.');
      const {group, audience} = preferences();
      await call('POST', {deviceToken: saved.deviceToken, subscription, group, audience, preferences: draft});
      save({...saved, group, audience, preferences: draft});
      message = 'Notification settings saved.';
    } catch (error) {
      message = error.message;
    } finally {
      busy = false;
      updateView();
    }
  });

  root.addEventListener('click', async event => {
    if (!event.target.closest('[data-reminder-toggle]') || busy || !url) return;
    busy = true;
    updateView();
    try {
      const {group, audience} = preferences();
      if (saved?.group) {
        await call('DELETE', {deviceToken: saved.deviceToken});
        save({deviceToken: saved.deviceToken, preferences: draft});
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

  window.addEventListener('online', () => { lastCheck = 0; void refresh(); });
  navigator.serviceWorker?.addEventListener('controllerchange', () => { void refresh(); });
  return refresh;
}
