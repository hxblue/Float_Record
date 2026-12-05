'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { desktopBridge, setup } = require('./helpers/renderer-host.cjs');

function projectsBridge(role = 'float') {
  const desktop = desktopBridge(role);
  desktop.openProjects = async () => {
    desktop.calls.push(['open-projects']);
    return { ok: true };
  };
  return desktop;
}

test('project ring opens directly with mouse and keyboard without starting recording or settings', async () => {
  const desktop = projectsBridge();
  const app = setup({ desktop });
  await app.flush();
  app.fire('openProjects', 'click');
  app.fire('openProjects', 'keydown', { key: 'Enter' });
  app.fire('openProjects', 'keydown', { key: ' ' });
  await app.flush();
  assert.equal(desktop.calls.filter(([kind]) => kind === 'open-projects').length, 3);
  assert.equal(app.api.state.phase, 'idle');
  assert.equal(app.tracks.length, 0);
  assert.equal(
    desktop.calls.some(([kind]) => kind === 'open-settings'),
    false,
  );
  assert.equal(app.$('settingsPanel').querySelector('#openProjectsButton'), null);
  assert.equal(app.$('floatModule').querySelectorAll('.ring-segment').length, 6);
});

test('project entry remains available during capture and pause without touching audio or its purpose', async () => {
  const desktop = projectsBridge();
  const app = setup({ desktop });
  await app.flush();
  await app.api.startRecording();
  for (const phase of ['recording', 'paused']) {
    if (phase === 'paused') {
      app.api.toggleRecording();
    }
    const actions = [...app.actions];
    const tracks = [...app.tracks];
    app.fire('openProjects', 'click');
    await app.flush();
    assert.equal(app.$('openProjects').getAttribute('aria-disabled'), 'false');
    assert.equal(app.api.state.phase, phase);
    assert.equal(app.api.state.purpose, 'recording');
    assert.deepEqual(app.actions, actions);
    assert.deepEqual(app.tracks, tracks);
    assert.equal(app.api.state.records.length, 0);
  }
  assert.equal(desktop.calls.filter(([kind]) => kind === 'open-projects').length, 2);
  app.api.stopRecording();
  await app.flush();
});

test('dragging the project sector suppresses its release click and the next click still works', async () => {
  const desktop = projectsBridge();
  const app = setup({ desktop });
  await app.flush();
  app.fire('openProjects', 'pointerdown', {
    button: 0,
    pointerId: 1,
    screenX: 150,
    screenY: 150,
  });
  app.fire('openProjects', 'pointerup', { pointerId: 1, screenX: 170, screenY: 170 });
  app.fire('openProjects', 'click');
  assert.equal(
    desktop.calls.some(([kind]) => kind === 'open-projects'),
    false,
  );
  app.advance(1);
  app.fire('openProjects', 'click');
  await app.flush();
  assert.equal(desktop.calls.filter(([kind]) => kind === 'open-projects').length, 1);
  assert.equal(app.api.state.phase, 'idle');
});

test('project opening errors are actionable and allow retry while recording continues', async () => {
  const desktop = projectsBridge();
  let attempts = 0;
  desktop.openProjects = async () => {
    attempts++;
    if (attempts === 1) {
      return { ok: false, error: '项目窗口暂时不可用，请重试。' };
    }
    if (attempts === 2) {
      throw new Error('synthetic bridge failure');
    }
    return { ok: true };
  };
  const app = setup({ desktop });
  await app.flush();
  await app.api.startRecording();
  app.fire('openProjects', 'click');
  await app.flush();
  assert.match(app.$('toast').textContent, /项目窗口暂时不可用/);
  app.fire('openProjects', 'click');
  await app.flush();
  assert.match(app.$('toast').textContent, /无法打开售前项目.*重试/);
  app.fire('openProjects', 'click');
  await app.flush();
  assert.equal(attempts, 3);
  assert.equal(app.api.state.phase, 'recording');
  assert.equal(app.api.state.records.length, 0);
  app.api.stopRecording();
  await app.flush();
});

test('project ring is disabled without the desktop capability and in the settings renderer', async () => {
  const missingCapability = desktopBridge();
  delete missingCapability.openProjects;
  for (const desktop of [undefined, missingCapability, projectsBridge('settings')]) {
    const app = setup({ desktop });
    await app.flush();
    assert.equal(app.$('openProjects').getAttribute('aria-disabled'), 'true');
    assert.equal(app.$('openProjects').getAttribute('tabindex'), '-1');
    app.fire('openProjects', 'click');
    app.fire('openProjects', 'focus');
    assert.equal(app.$('floatModule').dataset.preview, '');
    assert.equal(app.api.state.phase, 'idle');
    assert.equal(desktop?.calls.some(([kind]) => kind === 'open-projects') ?? false, false);
  }
});

test('project hover, keyboard focus and recording controls share icons and readable center labels', async () => {
  const desktop = projectsBridge();
  desktop.openTasks = async () => ({ ok: true });
  const app = setup({ desktop });
  await app.flush();
  app.fire('taskDrafts', 'focus');
  app.fire('openProjects', 'pointerenter');
  assert.equal(app.$('floatModule').dataset.preview, 'projects');
  assert.equal(app.$('actionLabel').textContent, '售前项目');
  app.fire('openProjects', 'pointerleave');
  assert.equal(app.$('actionLabel').textContent, '任务面板');
  app.fire('taskDrafts', 'blur');
  assert.equal(app.$('actionLabel').textContent, '');
  app.fire('toggleCapture', 'pointerenter');
  assert.equal(app.$('toggleCapture').dataset.action, 'start');
  assert.equal(app.$('actionLabel').textContent, '开始录音');
  await app.api.startRecording();
  assert.equal(app.$('toggleCapture').dataset.action, 'stop');
  assert.equal(app.$('actionLabel').textContent, '结束录音');
  app.fire('toggleCapture', 'pointerleave');
  app.fire('openSettings', 'focus');
  assert.equal(app.$('openSettings').dataset.action, 'pause');
  assert.equal(app.$('actionLabel').textContent, '暂停录音');
  app.api.stopRecording();
  await app.flush();
});
