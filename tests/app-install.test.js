import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindAppInstall} from '../src/app-install.js';

test('install controls switch between manual help, the native prompt, and installed mode', async () => {
  const button = {};
  const help = {};
  const message = {};
  const nodes = {'[data-install-app]': button, '[data-install-help]': help, '[data-app-installed]': message};
  const browser = new EventTarget();
  const standalone = Object.assign(new EventTarget(), {matches: false});
  browser.matchMedia = () => standalone;
  browser.navigator = {};
  const root = Object.assign(new EventTarget(), {
    closest: selector => nodes[selector],
    querySelector: () => ({querySelector: selector => nodes[selector]})
  });
  const {sync} = bindAppInstall(root, browser);
  sync();
  assert.equal(button.hidden, true);
  assert.equal(help.hidden, false);

  const prompt = Object.assign(new Event('beforeinstallprompt', {cancelable: true}), {
    prompt: async () => {},
    userChoice: Promise.resolve({outcome: 'dismissed'})
  });
  browser.dispatchEvent(prompt);
  assert.equal(prompt.defaultPrevented, true);
  assert.equal(button.hidden, false);
  root.dispatchEvent(new Event('click'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(button.hidden, true);
  assert.equal(help.hidden, false);

  standalone.matches = true;
  standalone.dispatchEvent(new Event('change'));
  assert.equal(help.hidden, true);
  assert.equal(message.hidden, false);
});
