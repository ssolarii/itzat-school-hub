const installSteps = `<ul>
  <li><strong>iPhone</strong> · In Safari, tap Share, then Add to Home Screen. Turn on Open as Web App if shown, then tap Add.</li>
  <li><strong>Android</strong> · In Chrome, open the menu and tap Add to Home screen, then Install.</li>
</ul>`;

export function appInstallView() {
  return `<section class="section" data-app-install>
    <h3>Schedule Assistant app</h3>
    <p data-app-installed hidden></p>
    <button type="button" class="button primary" data-install-app hidden>Install Schedule Assistant</button>
    <details data-install-help>
      <summary>How to add to your Home Screen</summary>
      ${installSteps}
    </details>
    <p role="status" data-install-status></p>
  </section>`;
}

export function bindAppInstall(root, browser = window) {
  const standalone = browser.matchMedia('(display-mode: standalone)');
  let prompt;
  let installed = false;
  const inApp = () => standalone.matches || browser.navigator.standalone === true;

  function sync() {
    const section = root.querySelector('[data-app-install]');
    if (!section) return;
    const app = inApp();
    const message = section.querySelector('[data-app-installed]');
    message.hidden = !app && !installed;
    message.textContent = app ? 'Schedule Assistant is open as an app.' : 'Schedule Assistant was added to this device.';
    section.querySelector('[data-install-app]').hidden = app || installed || !prompt;
    section.querySelector('[data-install-help]').hidden = app || installed;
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

  function showInstallSteps() {
    const dialog = browser.document.createElement('dialog');
    dialog.className = 'install-steps-dialog';
    dialog.setAttribute('aria-labelledby', 'install-steps-title');
    dialog.innerHTML = `<h2 id="install-steps-title">Add Schedule Assistant to your Home Screen</h2>${installSteps}
      <form method="dialog"><button type="submit" class="button primary">Done</button></form>`;
    browser.document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), {once:true});
    dialog.showModal();
  }

  async function install() {
    if (inApp() || installed) return;
    if (!prompt) return showInstallSteps();
    const installPrompt = prompt;
    prompt = undefined;
    try {
      await installPrompt.prompt();
      const {outcome} = await installPrompt.userChoice;
      if (outcome === 'accepted') installed = true;
    } catch {
      showInstallSteps();
    }
    sync();
  }
  root.addEventListener('click', event => {
    if (event.target.closest('[data-install-app]')) void install();
  });
  return {sync, install, isInstalled: () => inApp() || installed};
}
export function isAppleMobile(device = navigator) {
  return /iPhone|iPad|iPod/.test(device.userAgent)
    || (/Macintosh/.test(device.userAgent) && device.maxTouchPoints > 1);
}
