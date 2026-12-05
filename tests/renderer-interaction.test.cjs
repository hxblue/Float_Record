'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const { parseHTML } = require('linkedom');

const { css, html, root, setup } = require('./helpers/renderer-host.cjs');

test('initial UI has six ring controls, a separate hidden settings panel and a collapsed status panel', () => {
  const app = setup();
  assert.equal(app.$('floatModule').dataset.state, 'idle');
  assert.equal(app.$('settingsPanel').hidden, true);
  assert.equal(app.$('recordingPanel').getAttribute('aria-hidden'), 'true');
  assert.equal(app.$('floatModule').querySelectorAll('.ring-segment').length, 6);
  assert.equal(app.$('waveform').children.length, 33);
  assert.equal(
    app.$('logoControl').querySelector('img').getAttribute('src'),
    'Resources/Logo.flat.svg',
  );
});

test('single click starts, pauses, and resumes; paused time is excluded', async () => {
  const app = setup();
  app.fire('logoControl', 'click', { detail: 1 });
  app.advance(299);
  assert.equal(app.api.state.phase, 'idle');
  app.advance(1);
  await app.flush();
  assert.equal(app.recorder.state, 'recording');
  assert.equal(app.$('recordingPanel').getAttribute('aria-hidden'), 'false');
  app.advance(2000);
  app.fire('logoControl', 'click', { detail: 1 });
  app.advance(300);
  assert.equal(app.api.state.phase, 'paused');
  app.advance(5000);
  app.fire('logoControl', 'click', { detail: 1 });
  app.advance(300);
  assert.equal(app.recorder.state, 'recording');
  app.advance(2000);
  assert.ok(Math.abs(app.api.state.elapsed - 4.3) < 0.01);
});

test('a quick double click while idle never starts capture', async () => {
  const app = setup();
  app.fire('logoControl', 'click', { detail: 1 });
  app.advance(90);
  app.fire('logoControl', 'click', { detail: 2 });
  app.fire('logoControl', 'dblclick');
  app.advance(500);
  await app.flush();
  assert.deepEqual(app.actions, []);
  assert.equal(app.api.state.phase, 'idle');
});

test('double click ends capture without a pause, saves a file, and releases input tracks', async () => {
  const app = setup();
  await app.api.startRecording();
  app.advance(1500);
  app.fire('logoControl', 'click', { detail: 1 });
  app.advance(80);
  app.fire('logoControl', 'click', { detail: 2 });
  app.fire('logoControl', 'dblclick');
  await app.flush();
  assert.equal(app.api.state.phase, 'idle');
  assert.equal(app.actions.includes('pause'), false);
  assert.equal(app.api.state.records.length, 1);
  assert.equal(app.api.state.records[0].duration, '00:00:01');
  assert.equal(app.$('fileCount').textContent, '1');
  assert.equal(app.$('settingsPanel').hidden, false);
  assert.equal(app.$('filesView').hidden, false);
  assert.ok(app.tracks.filter((track) => track.kind === 'audio').some((track) => track.stopped));
  assert.ok(app.contexts.every((context) => context.closed));
});

test('double click while paused saves the recording without resuming it', async () => {
  const app = setup();
  await app.api.startRecording();
  app.advance(1200);
  app.api.toggleRecording();
  app.fire('logoControl', 'click', { detail: 1 });
  app.advance(70);
  app.fire('logoControl', 'click', { detail: 2 });
  app.fire('logoControl', 'dblclick');
  await app.flush();
  assert.equal(app.actions.includes('resume'), false);
  assert.equal(app.api.state.records[0].duration, '00:00:01');
  assert.equal(app.api.state.phase, 'idle');
});

test('dragging the Logo moves the module without starting recording', async () => {
  const app = setup();
  app.fire('logoControl', 'pointerdown', {
    button: 0,
    pointerId: 1,
    clientX: 80,
    clientY: 90,
    screenX: 500,
    screenY: 400,
  });
  app.fire('logoControl', 'pointermove', {
    clientX: 180,
    clientY: 160,
    screenX: 600,
    screenY: 470,
  });
  app.fire('logoControl', 'pointerup');
  app.fire('logoControl', 'click', { detail: 1 });
  app.advance(500);
  await app.flush();
  assert.equal(app.$('floatModule').style.left, '132px');
  assert.equal(app.$('floatModule').style.top, '102px');
  assert.deepEqual(app.actions, []);
});

test('right lower ring opens the independent settings dialog and Escape closes it', () => {
  const app = setup();
  app.fire('openSettings', 'click');
  assert.equal(app.$('settingsPanel').hidden, false);
  assert.equal(app.$('openSettings').getAttribute('aria-expanded'), 'true');
  assert.equal(app.$('floatModule').contains(app.$('settingsPanel')), false);
  app.fire('closeSettings', 'keydown', { key: 'Escape' });
  assert.equal(app.$('settingsPanel').hidden, true);
});

test('right upper ring hides the module and the restore control can reopen it', () => {
  const app = setup();
  app.fire('closeFloat', 'click');
  assert.equal(app.$('floatModule').hidden, true);
  assert.equal(app.$('restoreFloat').hidden, false);
  app.fire('restoreFloat', 'click');
  assert.equal(app.$('floatModule').hidden, false);
  assert.equal(app.$('restoreFloat').hidden, true);
});

test('upper ring is blocked during recording; lower ring pauses without opening settings', async () => {
  const app = setup();
  await app.api.startRecording();
  assert.equal(app.$('closeFloat').getAttribute('aria-disabled'), 'true');
  assert.equal(app.$('openSettings').getAttribute('aria-label'), '暂停录音');
  app.fire('closeFloat', 'click');
  assert.equal(app.api.state.phase, 'recording');
  assert.equal(app.$('floatModule').hidden, false);
  assert.equal(app.api.state.records.length, 0);
  app.fire('openSettings', 'click');
  assert.equal(app.api.state.phase, 'paused');
  assert.equal(app.$('settingsPanel').hidden, true);
  assert.equal(app.$('openSettings').getAttribute('aria-expanded'), 'false');
});

test('lower ring is blocked while paused; upper ring resumes without closing', async () => {
  const app = setup();
  await app.api.startRecording();
  app.api.toggleRecording();
  assert.equal(app.$('openSettings').getAttribute('aria-disabled'), 'true');
  assert.equal(app.$('closeFloat').getAttribute('aria-label'), '恢复录音');
  app.fire('openSettings', 'click');
  assert.equal(app.api.state.phase, 'paused');
  assert.equal(app.$('settingsPanel').hidden, true);
  app.fire('closeFloat', 'click');
  assert.equal(app.api.state.phase, 'recording');
  assert.equal(app.$('floatModule').hidden, false);
  assert.deepEqual(
    app.actions.filter((action) => ['start', 'pause', 'resume'].includes(action)),
    ['start', 'pause', 'resume'],
  );
});

test('ring keyboard actions follow recording states and idle actions return after stop', async () => {
  const app = setup();
  await app.api.startRecording();
  app.fire('closeFloat', 'keydown', { key: 'Enter' });
  assert.equal(app.api.state.phase, 'recording');
  app.fire('openSettings', 'keydown', { key: ' ' });
  assert.equal(app.api.state.phase, 'paused');
  app.fire('closeFloat', 'keydown', { key: 'Enter' });
  assert.equal(app.api.state.phase, 'recording');
  app.api.stopRecording();
  app.fire('closeFloat', 'click');
  app.fire('openSettings', 'click');
  assert.equal(app.$('floatModule').hidden, false);
  assert.equal(app.$('settingsPanel').hidden, true);
  await app.flush();
  assert.equal(app.api.state.phase, 'idle');
  app.fire('closeSettings', 'click');
  app.fire('openSettings', 'click');
  assert.equal(app.$('settingsPanel').hidden, false);
  app.fire('closeFloat', 'click');
  assert.equal(app.$('floatModule').hidden, true);
});

test('starting capture closes an open settings panel and blocks both rings until permissions settle', async () => {
  let resolve;
  const app = setup({
    micPromise: new Promise((done) => {
      resolve = done;
    }),
  });
  app.api.openSettings();
  const pending = app.api.startRecording();
  assert.equal(app.$('settingsPanel').hidden, true);
  app.fire('closeFloat', 'click');
  app.fire('openSettings', 'click');
  assert.equal(app.api.state.phase, 'starting');
  assert.equal(app.$('floatModule').hidden, false);
  assert.equal(app.$('settingsPanel').hidden, true);
  app.api.stopRecording();
  resolve({ getTracks: () => [{ stop() {} }] });
  await pending;
  assert.equal(app.api.state.phase, 'idle');
});

test('ring previews replace the center icon, retain keyboard focus and never extend the frame', async () => {
  const app = setup();
  app.fire('openSettings', 'pointerenter');
  assert.equal(app.$('floatModule').dataset.preview, 'settings');
  app.fire('openSettings', 'pointerleave');
  assert.equal(app.$('floatModule').dataset.preview, '');
  app.fire('toggleCapture', 'focus');
  assert.equal(app.$('floatModule').dataset.preview, 'start');
  app.fire('toggleCapture', 'blur');
  await app.api.startRecording();
  app.fire('openSettings', 'pointerenter');
  assert.equal(app.$('floatModule').dataset.preview, 'pause');
  app.fire('openSettings', 'pointerleave');
  app.fire('closeFloat', 'pointerenter');
  assert.equal(app.$('floatModule').dataset.preview, '');
  app.api.toggleRecording();
  assert.equal(app.$('floatModule').dataset.preview, 'start');
});

test('six ring geometry and two 120 degree endcaps retain flat styling', () => {
  const { document } = parseHTML(html);
  assert.equal(document.querySelectorAll('.ring-segment').length, 6);
  assert.equal(document.querySelectorAll('.panel-endcap').length, 2);
  assert.match(css, /height: 69px/);
  assert.ok(Math.abs((2 * Math.atan(69 / 2 / 19.92) * 180) / Math.PI - 120) < 0.02);
  assert.match(css, /width: 0;\s*height: 69px/);
  assert.match(css, /@keyframes center-cut/);
  assert.equal(
    document.querySelector('#glyph-close path').getAttribute('d'),
    'm20 20 24 24m0-24L20 44',
  );
  assert.equal(
    document.querySelector('#glyph-pause path').getAttribute('d'),
    'M19 15H29V49H19ZM35 15H45V49H35Z',
  );
  assert.notEqual(
    document.querySelector('.center-close').getAttribute('href'),
    document.querySelector('.center-pause').getAttribute('href'),
  );
  assert.match(css, /prefers-reduced-motion/);
  const logo = fs.readFileSync(path.join(root, 'Resources/Logo.flat.svg'), 'utf8');
  assert.doesNotMatch(html + css + logo, /(?:linear|radial|conic)-?gradient/i);
  assert.equal(document.querySelector('.gesture-help').hasAttribute('open'), false);
});

test('right middle previews start when idle and stop when recording or paused, distinct from close and pause', async () => {
  for (const pause of [false, true]) {
    const app = setup();
    app.fire('closeFloat', 'pointerenter');
    assert.equal(app.$('floatModule').dataset.preview, 'close');
    app.fire('closeFloat', 'pointerleave');
    app.fire('toggleCapture', 'pointerenter');
    assert.equal(app.$('floatModule').dataset.preview, 'start');
    assert.equal(app.$('toggleCapture').querySelector('title').textContent, '开始录音');
    app.fire('toggleCapture', 'click');
    await app.flush();
    assert.equal(app.api.state.phase, 'recording');
    assert.equal(app.$('floatModule').dataset.preview, 'stop');
    assert.equal(app.$('toggleCapture').querySelector('title').textContent, '结束录音');
    app.fire('toggleCapture', 'pointerleave');
    app.fire('openSettings', 'pointerenter');
    assert.equal(app.$('floatModule').dataset.preview, 'pause');
    app.fire('openSettings', 'pointerleave');
    app.fire('toggleCapture', 'focus');
    if (pause) {
      app.api.toggleRecording();
    }
    assert.equal(app.$('floatModule').dataset.preview, 'stop');
    app.fire('toggleCapture', 'click');
    assert.equal(app.$('floatModule').dataset.preview, '');
    await app.flush();
    assert.equal(app.api.state.phase, 'idle');
    assert.equal(app.api.state.records.length, 1);
    assert.equal(app.$('floatModule').dataset.preview, 'start');
  }
});
