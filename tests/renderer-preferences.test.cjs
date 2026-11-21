'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { setup } = require('./helpers/renderer-host.cjs');

test('configuration is saved automatically and the previous prototype preferences migrate', () => {
  const app = setup({ storage: { frprefs: JSON.stringify({ src: 'all', auto: false }) } });
  assert.equal(app.api.state.source, 'all');
  assert.equal(app.$('autoOpen').checked, false);
  const option = app.$('preferencesView').querySelector('[data-source="system"]');
  option.click();
  const prefs = JSON.parse(app.storage.get('float-record.settings.v1'));
  assert.deepEqual(prefs, { source: 'system', autoOpen: false, outputFormat: 'webm' });
});

test('blocked configuration storage still allows settings to change for the current session', () => {
  const app = setup({ blockStorage: true });
  app.api.setSource('system');
  app.api.saveSettings(true);
  assert.equal(app.api.state.source, 'system');
  assert.match(app.$('saveHint').textContent, /仅在本次页面/);
});

test('the source remains locked while recording', async () => {
  const app = setup();
  await app.api.startRecording();
  app.api.setSource('all');
  assert.equal(app.api.state.source, 'mic');
  assert.ok(
    [...app.$('preferencesView').querySelectorAll('[data-source]')].every(
      (button) => button.disabled,
    ),
  );
});
