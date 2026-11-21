'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

// Synthetic capture only; invoked after a private temp root has been allocated.
async function createFixture(options) {
  const { floating, snapshot, root, waitFor } = options;
  const outbox = path.join(root, 'outbox');
  await fs.mkdir(outbox);
  const call = (window, method, value) =>
    window.webContents.executeJavaScript(`window.floatDesktop.${method}(${JSON.stringify(value)})`);
  const click = (id) =>
    floating.webContents.executeJavaScript(
      `document.getElementById('${id}').dispatchEvent(new MouseEvent('click', {bubbles:true})); void 0`,
    );
  const manifests = async (directory = outbox) =>
    (await fs.readdir(directory)).filter((name) => name.endsWith('.completed.json'));
  const read = async (id) =>
    JSON.parse(await fs.readFile(path.join(outbox, `${id}.completed.json`), 'utf8'));
  async function record(format = 'wav') {
    const count = snapshot.records.length;
    assert.equal(
      await call(floating, 'savePreferences', {
        source: 'mic',
        autoOpen: false,
        outputFormat: format,
      }),
      true,
    );
    await click('toggleCapture');
    await waitFor(() => snapshot.phase === 'recording', 'handoff fake recording start');
    await new Promise((resolve) => {
      setTimeout(resolve, 350);
    });
    await click('toggleCapture');
    await waitFor(
      () => snapshot.phase === 'idle' && snapshot.records.length === count + 1,
      'handoff save/publication',
    );
    return snapshot.records[0];
  }

  return { ...options, outbox, call, click, manifests, read, record };
}
async function verifyWave(f) {
  const { settings, snapshot, store, openSettings, outbox, call, read, record } = f;
  await openSettings('settings');
  assert.equal(snapshot.handoffEnabled, false);
  assert.equal((await call(settings, 'configureHandoff', { enabled: true })).ok, false);
  assert.equal(
    (await call(settings, 'directory', { key: 'outboxPath', path: 'relative' })).ok,
    false,
  );
  assert.equal((await call(settings, 'directory', { key: 'outboxPath', path: outbox })).ok, true);
  assert.equal((await call(settings, 'configureHandoff', { enabled: true })).ok, true);
  const wave = await record();
  const completed = await read(wave.id),
    entry = store.entries.get(wave.id);
  assert.equal(completed.audio.container, 'wav');
  assert.equal(completed.audio.codec, 'pcm_s16le');
  assert.equal(completed.consumer.supported, true);
  assert.equal(completed.audio.path, entry.path);
  const bytes = await fs.readFile(entry.path);
  assert.equal(completed.audio.byteLength, bytes.length);
  assert.equal(completed.audio.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.ok(completed.audio.sampleRateHz > 0);
  assert.ok(completed.audio.durationMs > 0);
  assert.equal(completed.completedAt, entry.completedAt);
  assert.equal(
    (await call(settings, 'storeRecording', { id: 'forbidden', name: 'HJ_1.wav', bytes: [] })).ok,
    false,
  );

  return { wave, completed, entry };
}
async function verifyFallback(f) {
  const { floating, read, record } = f;
  await floating.webContents.executeJavaScript(
    `window.savedDecodeForHandoffTest=AudioContext.prototype.decodeAudioData; AudioContext.prototype.decodeAudioData=async()=>{throw new Error('synthetic conversion failure')}; void 0`,
  );
  let fallback;
  try {
    fallback = await record();
  } finally {
    await floating.webContents.executeJavaScript(
      `AudioContext.prototype.decodeAudioData=window.savedDecodeForHandoffTest; delete window.savedDecodeForHandoffTest; void 0`,
    );
  }
  const fallbackManifest = await read(fallback.id);
  assert.equal(fallbackManifest.audio.container, 'webm');
  assert.equal(fallbackManifest.audio.codec, null);
  assert.equal(fallbackManifest.output.conversionError, 'WAV_CONVERSION_FAILED');
  assert.equal(fallbackManifest.output.fallbackOccurred, true);
  assert.equal(fallbackManifest.consumer.supported, false);
  assert.ok(fallback.name.endsWith('.webm'));
}
async function verifyIndependentAndOutboxFailure(f) {
  const { floating, settings, store, outbox, call, manifests, record, count } = f;

  assert.equal((await call(settings, 'configureHandoff', { enabled: false })).ok, true);
  const independent = await record();
  assert.ok(store.entries.has(independent.id));
  assert.equal((await manifests()).length, count);

  assert.equal((await call(settings, 'configureHandoff', { enabled: true })).ok, true);
  await fs.rename(outbox, outbox + '-moved');
  const notPublished = await record();
  assert.ok(store.entries.has(notPublished.id));
  assert.equal((await manifests(outbox + '-moved')).length, count);
  const hint = await floating.webContents.executeJavaScript(
    `document.getElementById('handoffHint').textContent`,
  );
  assert.match(hint, /外部交接失败/);
  // Disabling remains possible even when the configured directory has vanished.
  assert.equal((await call(settings, 'configureHandoff', { enabled: false })).ok, true);
  await fs.rename(outbox + '-moved', outbox);
  assert.equal((await call(settings, 'configureHandoff', { enabled: true })).ok, true);
}
async function verifySaveFailure(f) {
  const { floating, settings, snapshot, store, root, call, manifests, record, count } = f;
  const storage = path.join(root, 'storage-will-vanish');
  await fs.mkdir(storage);
  const previousStorage = snapshot.storagePath;
  assert.equal((await call(settings, 'directory', { key: 'storagePath', path: storage })).ok, true);
  await fs.rmdir(storage);
  const saveFailed = await record();
  assert.equal(store.entries.has(saveFailed.id), false);
  assert.equal((await manifests()).length, count);
  assert.match(
    await floating.webContents.executeJavaScript(`document.getElementById('toast').textContent`),
    /缓存写入失败/,
  );
  assert.equal(
    (await call(settings, 'directory', { key: 'storagePath', path: previousStorage })).ok,
    true,
  );
  assert.equal((await call(settings, 'configureHandoff', { enabled: false })).ok, true);
}
async function verifyPreservedHistory(f) {
  const { read, wave, completed, entry } = f;
  assert.deepEqual(await read(wave.id), completed);
  assert.equal((await fs.stat(entry.path)).size, completed.audio.byteLength);
}
async function run(options) {
  const f = await createFixture(options);
  Object.assign(f, await verifyWave(f));
  await verifyFallback(f);
  f.count = (await f.manifests()).length;
  await verifyIndependentAndOutboxFailure(f);
  await verifySaveFailure(f);
  await verifyPreservedHistory(f);
  console.log(
    'DESKTOP_HANDOFF_SMOKE_OK: synthetic microphone; PCM WAV actual metadata/hash; real conversion-failure fallback; opt-in/off; vanished outbox; save failure; no false completion; audio retained; no Voice/DSH invoked.',
  );
}
module.exports = { run };
