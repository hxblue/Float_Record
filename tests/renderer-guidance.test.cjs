'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { desktopBridge, setup } = require('./helpers/renderer-host.cjs');

function bridge() {
  const desktop = desktopBridge();
  let onGuidance;
  desktop.onGuidance = (listener) => {
    onGuidance = listener;
    return () => {};
  };
  desktop.guide = (update) => onGuidance(update);
  desktop.startGuidance = async (id) => {
    desktop.calls.push(['guide-start', id]);
    return { ok: true, enabled: true };
  };
  desktop.endGuidance = async (value) => {
    desktop.calls.push(['guide-end', value]);
    return { ok: true };
  };
  desktop.guidanceAudio = (value) => desktop.calls.push(['guide-pcm', value]);
  return desktop;
}

function emit(context) {
  for (const processor of context.processors) {
    processor.onaudioprocess?.({
      inputBuffer: {
        getChannelData: () => new Float32Array(4096).fill(0.5),
      },
    });
  }
}

test('guidance taps the existing mixed stream and detaches while paused or stopped', async () => {
  const desktop = bridge();
  const app = setup({ desktop });
  await app.flush();
  app.api.setSource('all');
  await app.api.startRecording();
  const context = app.contexts[0];
  const record = app.recorder;
  const source = context.connections.at(-1).stream;
  assert.equal(source, record.stream);
  assert.equal(context.sampleRate, 48000);
  assert.equal(app.actions.filter((action) => action === 'request-mic').length, 1);
  assert.equal(app.actions.filter((action) => action === 'request-display').length, 1);
  emit(context);
  const firstCount = desktop.calls.filter(([kind]) => kind === 'guide-pcm').length;
  assert(firstCount > 0);
  app.api.toggleRecording();
  emit(context);
  assert.equal(desktop.calls.filter(([kind]) => kind === 'guide-pcm').length, firstCount);
  assert.equal(desktop.calls.filter(([kind]) => kind === 'guide-end').at(-1)[1].reason, 'paused');
  app.api.toggleRecording();
  await app.flush();
  emit(context);
  assert(desktop.calls.filter(([kind]) => kind === 'guide-pcm').length > firstCount);
  assert.equal(app.contexts.length, 1);
  app.api.stopRecording();
  await app.flush();
  assert.equal(app.api.state.phase, 'idle');
  assert.equal(app.api.state.records.length, 1);
  // Closing AudioContext owns the generated destination; acquired source tracks
  // are separately stopped by CaptureController, as on the real media host.
  assert(context.closed);
  assert(
    app.tracks
      .filter((track) => !record.stream.getTracks().includes(track))
      .every((track) => track.stopped),
  );
  assert(context.processors.every((processor) => processor.onaudioprocess === null));
});

test('guidance connection failures release the audio tap while local recording and saving continue', async () => {
  const desktop = bridge();
  const app = setup({ desktop });
  await app.flush();
  await app.api.startRecording();
  const id = desktop.calls.find(([kind]) => kind === 'guide-start')[1];
  const context = app.contexts[0];
  desktop.guide({ status: 'unavailable', segmentId: id });
  emit(context);
  assert.equal(app.api.state.phase, 'recording');
  assert.equal(desktop.calls.filter(([kind]) => kind === 'guide-pcm').length, 0);
  app.api.stopRecording();
  await app.flush();
  assert.equal(app.api.state.records[0].cached, true);
});

test('unavailable guidance at startup still permits one normal recording', async () => {
  const desktop = bridge();
  desktop.startGuidance = async () => ({ ok: false, error: 'synthetic service failure' });
  const app = setup({ desktop });
  await app.flush();
  await app.api.startRecording();
  assert.equal(app.api.state.phase, 'recording');
  assert.equal(app.contexts[0].processors.length, 0);
  app.api.stopRecording();
  await app.flush();
  assert.equal(app.api.state.records.length, 1);
});

test('cancelling before guidance startup returns cannot begin microphone capture', async () => {
  const desktop = bridge();
  let finish;
  desktop.startGuidance = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  const app = setup({ desktop });
  await app.flush();
  const pending = app.api.startRecording();
  app.api.stopRecording();
  finish({ ok: true, enabled: true });
  await pending;
  assert.equal(app.api.state.phase, 'idle');
  assert(!app.actions.includes('request-mic'));
  assert.equal(app.api.state.records.length, 0);
  assert.equal(desktop.calls.filter(([kind]) => kind === 'guide-end').length, 1);
});
