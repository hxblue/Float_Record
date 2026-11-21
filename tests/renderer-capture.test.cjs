'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { desktopBridge, setup } = require('./helpers/renderer-host.cjs');

test('denied microphone permissions leave the module idle with no audio context', async () => {
  const app = setup({ denyMic: true });
  await app.api.startRecording();
  assert.equal(app.api.state.phase, 'idle');
  assert.equal(app.contexts.length, 0);
  assert.match(app.$('toast').textContent, /未获得录音权限/);
});

test('missing shared audio reports an error and releases the screen track', async () => {
  const app = setup({ noSystemAudio: true });
  app.api.setSource('system');
  await app.api.startRecording();
  assert.equal(app.api.state.phase, 'idle');
  assert.match(app.$('toast').textContent, /未获取共享音频/);
  assert.ok(app.tracks.every((track) => track.stopped));
});

test('all-source mode captures and mixes both microphone and shared audio', async () => {
  const app = setup();
  app.api.setSource('all');
  await app.api.startRecording();
  assert.equal(app.api.state.phase, 'recording');
  assert.ok(app.actions.includes('request-display'));
  assert.ok(app.actions.includes('request-mic'));
  assert.equal(app.contexts[0].connections.length, 4);
  app.frame();
  assert.ok(parseFloat(app.$('waveform').firstElementChild.style.height) > 3);
  app.tracks.find((track) => track.kind === 'video').end();
  await app.flush();
  assert.equal(app.api.state.phase, 'idle');
  assert.equal(app.api.state.records.length, 1);
});

test('cancelling pending capture holds the start lock and stops a late permission result', async () => {
  let resolve;
  const pending = new Promise((done) => {
    resolve = done;
  });
  const app = setup({ micPromise: pending });
  const start = app.api.startRecording();
  assert.equal(app.api.state.phase, 'starting');
  app.api.stopRecording();
  await app.api.startRecording();
  assert.equal(app.actions.filter((action) => action === 'request-mic').length, 1);
  const lateTrack = {
    stopped: false,
    stop() {
      this.stopped = true;
    },
  };
  resolve({ getTracks: () => [lateTrack] });
  await start;
  assert.equal(lateTrack.stopped, true);
  assert.equal(app.api.state.phase, 'idle');
});

test('paused waveforms stop scheduling frames and resume without changing elapsed time', async () => {
  const app = setup();
  await app.api.startRecording();
  assert.notEqual(app.api.state.animation, null);
  app.advance(1200);
  app.api.toggleRecording();
  const elapsed = app.api.state.elapsed;
  assert.equal(app.api.state.animation, null);
  app.frame();
  app.advance(500);
  assert.equal(app.api.state.elapsed, elapsed);
  assert.ok([...app.$('waveform').children].every((bar) => bar.style.height === '3px'));
  app.api.toggleRecording();
  assert.notEqual(app.api.state.animation, null);
  app.frame();
  assert.ok(parseFloat(app.$('waveform').firstElementChild.style.height) > 3);
  app.api.stopRecording();
  await app.flush();
});

test('repeated stop callbacks finalize once and cannot interfere with a later recorder', async () => {
  const desktop = desktopBridge();
  let releaseSave;
  desktop.storeRecording = (value) => {
    desktop.calls.push(['store-recording', value]);
    return new Promise((resolve) => {
      releaseSave = resolve;
    });
  };
  const app = setup({ desktop });
  await app.flush();
  await app.api.startRecording();
  const previous = app.recorder;
  app.api.stopRecording();
  await app.flush();
  assert.equal(app.api.state.phase, 'stopping');
  previous.dispatchEvent(new Event('stop'));
  app.api.stopRecording();
  await app.api.startRecording();
  assert.equal(desktop.calls.filter(([kind]) => kind === 'store-recording').length, 1);
  releaseSave({ ok: true });
  await app.flush();
  assert.equal(app.api.state.phase, 'idle');
  assert.equal(app.api.state.records.length, 1);
  await app.api.startRecording();
  previous.dispatchEvent(new Event('stop'));
  previous.dispatchEvent(new Event('error'));
  const event = new Event('dataavailable');
  event.data = new Blob(['stale']);
  previous.dispatchEvent(event);
  assert.equal(app.api.state.phase, 'recording');
  assert.equal(app.api.state.chunks.length, 0);
  app.api.stopRecording();
  await app.flush();
  releaseSave({ ok: true });
  await app.flush();
  assert.equal(app.api.state.records.length, 2);
});

test('an encoder-initiated stop enters saving before persistence and freezes its clock', async () => {
  const desktop = desktopBridge();
  const app = setup({ desktop });
  await app.flush();
  desktop.storeRecording = async () => {
    assert.equal(app.api.state.phase, 'stopping');
    return { ok: true };
  };
  await app.api.startRecording();
  app.advance(1300);
  app.recorder.stop();
  await app.flush();
  assert.equal(app.api.state.phase, 'idle');
  assert.equal(app.api.state.records.length, 1);
  assert.equal(app.api.state.records[0].cached, true);
  const elapsed = app.api.state.elapsed;
  app.advance(1000);
  assert.equal(app.api.state.elapsed, elapsed);
});
