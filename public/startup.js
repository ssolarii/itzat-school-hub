(function () {
  const loader = document.getElementById('startup-progress');
  if (!loader) return;

  function progress(value) {
    const label = value + '%';
    loader.style.setProperty('--loaded', label);
    loader.setAttribute('aria-valuenow', value);
    loader.dataset.label = label;
    loader.firstElementChild.textContent = label;
  }

  function failed(event) {
    if (!loader.isConnected || event.type === 'error' && event.target !== window && event.target.type !== 'module') return;
    loader.setAttribute('role', 'alert');
    loader.removeAttribute('aria-label');
    loader.removeAttribute('aria-valuenow');
    loader.firstElementChild.textContent = 'Could not load the site. Reload to try again.';
  }

  window.addEventListener('error', failed, true);
  window.addEventListener('unhandledrejection', failed);
  window.schoolStartup = {
    progress,
    finish() {
      delete window.schoolStartup;
      progress(94);
      const fontTimeout = new Promise(resolve => window.setTimeout(resolve, 400));
      // The first paint registers the fonts used by the actual screen.
      window.requestAnimationFrame(() => {
        void Promise.race([document.fonts?.ready, fontTimeout]).then(() => {
          progress(100);
          window.removeEventListener('error', failed, true);
          window.removeEventListener('unhandledrejection', failed);
          if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            loader.remove();
            return;
          }
          loader.setAttribute('aria-hidden', 'true');
          loader.classList.add('is-ready');
          window.setTimeout(() => loader.remove(), 140);
        });
      });
    },
  };
  progress(25);
})();
