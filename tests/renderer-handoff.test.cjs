'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { desktopBridge, setup } = require('./helpers/renderer-host.cjs');

test('handoff defaults off, needs an explicit desktop toggle and survives a preference echo during path validation', async () => {
  const desktop = desktopBridge('settings');
  const app = setup({ desktop });
  await app.flush();
  assert.equal(app.$('handoffEnabled').checked, false);
  assert.equal(
    desktop.calls.some(([kind]) => kind === 'configure-handoff'),
    false,
  );
  desktop.directory = async (value) => {
    desktop.snapshot({
      phase: 'idle',
      source: 'mic',
      autoOpen: false,
      handoffEnabled: false,
      outboxPath: value.path,
      records: [],
    });
    return { ok: true, path: value.path };
  };
  app.$('outboxPath').value = 'D:\\handoff';
  app.$('handoffEnabled').checked = true;
  app.fire('handoffEnabled', 'change');
  await app.flush();
  assert.equal(
    desktop.calls.filter(([kind]) => kind === 'configure-handoff').at(-1)[1].enabled,
    true,
  );
  assert.equal(app.$('handoffEnabled').checked, true);
});

test('failed outbox enable reverts the toggle and reports a diagnostic; browser cannot enable handoff', async () => {
  const desktop = desktopBridge('settings');
  desktop.configureHandoff = async () => ({ ok: false, error: 'outbox is missing' });
  const app = setup({ desktop });
  await app.flush();
  app.$('handoffEnabled').checked = true;
  app.fire('handoffEnabled', 'change');
  await app.flush();
  assert.equal(app.$('handoffEnabled').checked, false);
  assert.match(app.$('handoffHint').textContent, /outbox is missing/);
  const browser = setup();
  assert.equal(browser.$('handoffEnabled').disabled, true);
  assert.equal(browser.$('outboxPath').disabled, true);
});

test('outbox publication failure does not masquerade as a cache failure and WAV fallback carries a conversion error', async () => {
  const desktop = desktopBridge();
  desktop.storeRecording = async (value) => {
    desktop.calls.push(['store-recording', value]);
    return { ok: true, handoff: { status: 'failed', error: 'rename denied' } };
  };
  const app = setup({ desktop });
  await app.flush();
  app.sandbox.AudioContext.prototype.decodeAudioData = async () => {
    throw new Error('decode');
  };
  app.$('outputFormat').value = 'wav';
  app.fire('outputFormat', 'change');
  await app.api.startRecording();
  app.api.stopRecording();
  await app.flush();
  assert.equal(app.api.state.records[0].cached, true);
  const request = desktop.calls.filter(([kind]) => kind === 'store-recording').at(-1)[1];
  assert.equal(request.conversionError, 'WAV_CONVERSION_FAILED');
  assert.match(request.name, /\.webm$/);
  assert.match(app.$('toast').textContent, /录音已保存.*外部交接失败/);
  assert.match(app.$('handoffHint').textContent, /rename denied/);
});
