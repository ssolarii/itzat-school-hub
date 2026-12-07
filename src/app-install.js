export function appInstallView() {
  return `<section class="section" data-app-install>
    <h3>Schedule Assistant app</h3>
    <p data-app-installed hidden></p>
    <button type="button" class="button primary" data-install-app hidden>Install Schedule Assistant</button>
    <details data-install-help>
      <summary>How to add to your Home Screen</summary>
      <ul>
        <li><strong>iPhone</strong> · In Safari, tap Share, then Add to Home Screen. Turn on Open as Web App if shown, then tap Add.</li>
        <li><strong>Android</strong> · In Chrome, open the menu and tap Add to Home screen, then Install.</li>
      </ul>
    </details>
    <p role="status" data-install-status></p>
  </section>`;
}

export function bindAppInstall(root, browser = window) {
  const standalone = browser.matchMedia('(display-mode: standalone)');
  let prompt;
  let installed = false;

  function sync() {
    const section = root.querySelector('[data-app-install]');
    if (!section) return;
    const inApp = standalone.matches || browser.navigator.standalone === true;
    const message = section.querySelector('[data-app-installed]');
    message.hidden = !inApp && !installed;
    message.textContent = inApp ? 'Schedule Assistant is open as an app.' : 'Schedule Assistant was added to this device.';
    section.querySelector('[data-install-app]').hidden = inApp || installed || !prompt;
    section.querySelector('[data-install-help]').hidden = inApp || installed;
  }

  browser.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    prompt = event;
    installed = false;
    sync();
  });
  browser.addEventListener('appinstalled', () => {
    prompt = undefined;
    installed = true;
    sync();
  });
  standalone.addEventListener('change', sync);

  root.addEventListener('click', async event => {
    if (!event.target.closest('[data-install-app]') || !prompt) return;
    const installPrompt = prompt;
    prompt = undefined;
    try {
      await installPrompt.prompt();
      const {outcome} = await installPrompt.userChoice;
      if (outcome === 'accepted') installed = true;
    } catch {
      const status = root.querySelector('[data-install-status]');
      if (status) status.textContent = 'Use the browser menu to install Schedule Assistant.';
    }
    sync();
  });
  return sync;
}
