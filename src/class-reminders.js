export function classRemindersView() {
  return `<section class="section" data-class-reminders>
    <h3>Next-class reminders</h3>
    <p>Get a notification five minutes before class, even when Schedule Assistant is closed.</p>
    <button type="button" class="button secondary" data-reminder-toggle hidden></button>
    <p role="status" data-reminder-status></p>
  </section>`;
}

export function bindClassReminders({root, url, storage, preferences}) {
  const storageKey = 'isa.class-reminders.v1';
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const needsHomeScreen = appleMobile && navigator.standalone !== true
    && !window.matchMedia('(display-mode: standalone)').matches;
  let saved;
  try { saved = JSON.parse(storage.getItem(storageKey)); } catch {}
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
    const {student, group} = preferences();
    const blocked = globalThis.Notification?.permission === 'denied';
    button.hidden = !saved?.group && (!student || !registration || blocked);
    button.disabled = busy;
    button.textContent = saved?.group ? 'Turn off reminders' : 'Turn on reminders';
    panel.querySelector('[data-reminder-status]').textContent = message
      || (blocked ? 'Notifications are blocked in your device settings.'
        : saved?.group ? `Reminders are on for ${saved.group}.`
        : !student ? 'Reminders are available in the Student view.'
        : needsHomeScreen ? 'Add Schedule Assistant to your Home Screen and open it from its icon.'
        : !('PushManager' in window) ? 'This browser does not support class reminders.'
        : !registration ? 'Connecting to the reminder service…'
        : `Enable reminders for ${group} on this device.`);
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
    const {student, group} = preferences();
    updateView();
    if (root.querySelector('[data-class-reminders]')) await prepare();
    if (!student || !saved?.group || busy || !navigator.onLine || (group === lastPreference && Date.now() - lastCheck < 300_000)) return;
    lastPreference = group;
    lastCheck = Date.now();
    busy = true;
    updateView();
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const subscription = await reg?.pushManager.getSubscription();
      if (!subscription) {
        await call('DELETE', {deviceToken: saved.deviceToken});
        save({deviceToken: saved.deviceToken});
        message = 'Turn on reminders again to reconnect this device.';
        return;
      }
      await call('POST', {deviceToken: saved.deviceToken, subscription, group});
      if (saved.group !== group) save({...saved, group});
      message = '';
    } catch {
      message = `Could not update reminders. The service may still be set to ${saved.group}.`;
    } finally {
      busy = false;
      updateView();
    }
  }

  root.addEventListener('click', async event => {
    if (!event.target.closest('[data-reminder-toggle]') || busy || !url) return;
    busy = true;
    updateView();
    try {
      const {student, group} = preferences();
      if (saved?.group) {
        await call('DELETE', {deviceToken: saved.deviceToken});
        save({deviceToken: saved.deviceToken});
        message = 'Next-class reminders are off.';
        await navigator.serviceWorker?.getRegistration().then(async reg => {
          const subscription = await reg?.pushManager.getSubscription();
          await subscription?.unsubscribe();
        }).catch(() => {}); // The server has already removed this device.
      } else if (registration && student) {
        if (!saved?.deviceToken) {
          const deviceToken = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
          save({deviceToken});
        }
        const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), b => b.charCodeAt(0));
        const subscription = await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
        await call('POST', {deviceToken: saved.deviceToken, subscription, group});
        save({...saved, group});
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
