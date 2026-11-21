'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { desktopBridge, setup } = require('./helpers/renderer-host.cjs');

test('native settings mirror the recording owner and send deletion commands without capturing audio', async () => {
  const desktop = desktopBridge('settings');
  const app = setup({ desktop });
  await app.flush();
  desktop.snapshot({
    phase: 'idle',
    source: 'all',
    autoOpen: true,
    records: [
      {
        id: 'one',
        name: 'record.webm',
        url: 'blob:one',
        duration: '00:00:01',
        source: '全部音源',
        size: 1200,
      },
    ],
  });
  assert.equal(app.$('settingsPanel').hidden, false);
  assert.equal(app.$('fileCount').textContent, '1');
  assert.equal(app.api.state.source, 'all');
  app.fire('selectAll', 'click');
  app.fire('clearFiles', 'click');
  assert.ok(
    desktop.calls.some(
      ([kind, value]) =>
        kind === 'file-action' && value.action === 'delete' && value.ids.includes('one'),
    ),
  );
  assert.equal(app.api.state.records.length, 1);
  assert.deepEqual(app.actions, []);
  app.fire('closeSettings', 'click');
  assert.ok(desktop.calls.some(([kind]) => kind === 'hide-settings'));
});

test('unsupported output encoding releases acquired inputs', async () => {
  const app = setup({ unsupportedMime: true });
  await app.api.startRecording();
  assert.equal(app.api.state.phase, 'idle');
  assert.equal(app.api.state.recorder, null);
  assert.match(app.$('toast').textContent, /不支持所选录音格式/);
  assert.ok(app.contexts.every((context) => context.closed));
  assert.ok(
    app.contexts[0].connections.every(({ stream }) =>
      stream.getTracks().every((track) => track.stopped),
    ),
  );
});

test('WAV selection produces actual PCM bytes and format is locked during recording', async () => {
  const app = setup();
  app.$('outputFormat').value = 'wav';
  app.fire('outputFormat', 'change');
  await app.api.startRecording();
  app.$('outputFormat').value = 'webm';
  app.fire('outputFormat', 'change');
  assert.equal(app.api.state.outputFormat, 'wav');
  app.api.stopRecording();
  await app.flush();
  const record = app.api.state.records[0];
  assert.match(record.name, /\.wav$/);
  assert.equal(
    Buffer.from(await record.blob.arrayBuffer())
      .subarray(0, 4)
      .toString(),
    'RIFF',
  );
  assert.ok(app.contexts.every((context) => context.closed));
});

test('select all, invert and selected deletion leave unselected recordings and disabled empty actions', async () => {
  const app = setup();
  for (let i = 0; i < 3; i++) {
    await app.api.startRecording();
    app.api.stopRecording();
    await app.flush();
  }
  app.fire('selectAll', 'click');
  assert.match(app.$('selectionCount').textContent, /已选 3/);
  app.fire('invertSelection', 'click');
  assert.equal(app.$('clearFiles').disabled, true);
  const first = app.$('recordList').querySelector('input');
  first.checked = true;
  first.dispatchEvent(new app.sandbox.document.defaultView.Event('change', { bubbles: true }));
  app.fire('clearFiles', 'click');
  assert.equal(app.api.state.records.length, 2);
  assert.equal(app.revoked.length, 1);
  app.fire('selectAll', 'click');
  app.fire('clearSelection', 'click');
  assert.equal(app.$('downloadSelected').disabled, true);
});

test('directory operations and folder opening use only the desktop bridge', async () => {
  const desktop = desktopBridge('settings');
  const app = setup({ desktop });
  await app.flush();
  app.$('storagePath').value = 'D:\\recordings';
  app.fire('storagePath', 'change');
  await app.flush();
  assert.ok(
    desktop.calls.some(
      ([kind, value]) =>
        kind === 'directory' && value.key === 'storagePath' && value.path === 'D:\\recordings',
    ),
  );
  assert.equal(app.$('storagePath').getAttribute('aria-invalid'), 'false');
  app.$('filesView').querySelector('[data-open-folder="downloadPath"]').click();
  await app.flush();
  assert.ok(
    desktop.calls.some(([kind, value]) => kind === 'open-folder' && value === 'downloadPath'),
  );
});

test('desktop owner caches audio before returning idle and exports selected IDs only', async () => {
  const desktop = desktopBridge();
  const app = setup({ desktop });
  await app.flush();
  await app.api.startRecording();
  app.api.stopRecording();
  await app.flush();
  assert.ok(
    desktop.calls.some(([kind, value]) => kind === 'store-recording' && value.bytes.byteLength > 0),
  );
  app.fire('selectAll', 'click');
  app.fire('downloadSelected', 'click');
  await app.flush();
  assert.equal(
    desktop.calls.filter(([kind]) => kind === 'download-records').at(-1)[1].ids.length,
    1,
  );
});

test('failed WAV decode preserves the original recording with its actual extension', async () => {
  const app = setup();
  app.sandbox.AudioContext.prototype.decodeAudioData = async () => {
    throw new Error('decode');
  };
  app.$('outputFormat').value = 'wav';
  app.fire('outputFormat', 'change');
  await app.api.startRecording();
  app.api.stopRecording();
  await app.flush();
  assert.equal(app.api.state.phase, 'idle');
  assert.match(app.api.state.records[0].name, /\.webm$/);
  assert.match(app.$('toast').textContent, /WAV 转换失败/);
  assert.ok(app.contexts.every((context) => context.closed));
});

test('cache failure keeps a playable recording and includes its bytes in export fallback', async () => {
  const desktop = desktopBridge();
  desktop.storeRecording = async () => ({ ok: false, error: 'disk full' });
  const app = setup({ desktop });
  await app.flush();
  await app.api.startRecording();
  app.api.stopRecording();
  await app.flush();
  assert.equal(app.api.state.records[0].cached, false);
  assert.match(app.$('toast').textContent, /缓存写入失败/);
  app.fire('selectAll', 'click');
  app.fire('downloadSelected', 'click');
  await app.flush();
  const request = desktop.calls.filter(([kind]) => kind === 'download-records').at(-1)[1];
  assert.equal(request.fallback.length, 1);
  assert.ok(request.fallback[0].bytes.byteLength > 0);
});

test('invalid manual directory remains visibly invalid and does not report a saved configuration', async () => {
  const desktop = desktopBridge('settings');
  desktop.directory = async () => ({ ok: false, error: 'not writable' });
  const app = setup({ desktop });
  await app.flush();
  app.$('storagePath').value = 'D:\\invalid';
  app.fire('saveSettings', 'click');
  await app.flush();
  assert.equal(app.$('storagePath').getAttribute('aria-invalid'), 'true');
  assert.match(app.$('directoryHint').textContent, /not writable/);
  assert.equal(
    desktop.calls.some(([kind]) => kind === 'preferences'),
    false,
  );
});
