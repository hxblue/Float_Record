'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { desktopBridge, setup } = require('./helpers/renderer-host.cjs');

test('unified task ring opens drafts by mouse and keyboard and suppresses clicks after dragging', async () => {
  const desktop = desktopBridge();
  const tabs = [];
  desktop.openTasks = async (tab) => {
    tabs.push(tab);
    return { ok: true };
  };
  const app = setup({ desktop });
  await app.flush();
  app.fire('taskDrafts', 'keydown', { key: ' ' });
  app.fire('taskDrafts', 'click');
  app.fire('taskDrafts', 'pointerdown', { button: 0, pointerId: 1, screenX: 150, screenY: 150 });
  app.fire('taskDrafts', 'pointermove', { pointerId: 1, screenX: 173, screenY: 159 });
  app.fire('taskDrafts', 'pointerup', { pointerId: 1, screenX: 173, screenY: 159 });
  app.fire('taskDrafts', 'click');
  assert.deepEqual(tabs, ['drafts', 'drafts']);
  assert.equal(app.api.state.phase, 'idle');
});

test('desktop Logo drag controls the native window without changing page coordinates', async () => {
  const desktop = desktopBridge();
  const app = setup({ desktop });
  await app.flush();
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
  assert.deepEqual(
    desktop.calls.filter(([kind]) => kind === 'drag'),
    [
      ['drag', true],
      ['drag', false],
    ],
  );
  assert.equal(app.$('floatModule').style.left, '');
  assert.equal(app.$('floatModule').style.top, '');
  assert.equal(app.api.state.phase, 'idle');
});

test('desktop ring actions open a native settings window and close the actual floating window', async () => {
  const desktop = desktopBridge();
  const app = setup({ desktop });
  await app.flush();
  app.fire('openSettings', 'click');
  assert.ok(desktop.calls.some(([kind]) => kind === 'open-settings'));
  assert.equal(app.$('settingsPanel').hidden, true);
  app.fire('closeFloat', 'click');
  assert.ok(desktop.calls.some(([kind]) => kind === 'close'));
  assert.equal(app.$('restoreFloat').hidden, true);
});

test('desktop phase changes publish recording state and prevent window close while recording', async () => {
  const desktop = desktopBridge();
  const app = setup({ desktop });
  await app.flush();
  await app.api.startRecording();
  assert.ok(
    desktop.calls.some(([kind, value]) => kind === 'publish' && value.phase === 'recording'),
  );
  app.fire('closeFloat', 'click');
  assert.equal(
    desktop.calls.some(([kind]) => kind === 'close'),
    false,
  );
  app.api.stopRecording();
  await app.flush();
  const published = desktop.calls.filter(([kind]) => kind === 'publish').at(-1)[1];
  assert.equal(published.records.length, 1);
  assert.equal(published.records[0].size > 0, true);
  assert.equal(published.phase, 'idle');
});

test('desktop frame and rings drag without invoking their release actions', async () => {
  for (const id of ['dragHub', 'openSettings', 'closeFloat']) {
    const desktop = desktopBridge();
    const app = setup({ desktop });
    await app.flush();
    app.fire(id, 'pointerdown', { button: 0, pointerId: 2, screenX: 100, screenY: 100 });
    // Client coordinates stay constant while the native window follows the cursor.
    app.fire(id, 'pointermove', {
      pointerId: 2,
      screenX: 125,
      screenY: 135,
      clientX: 40,
      clientY: 40,
    });
    app.fire(id, 'pointerup', { pointerId: 2, screenX: 125, screenY: 135 });
    app.fire(id, 'click', { detail: 1 });
    assert.equal(
      desktop.calls.some(([kind]) => ['close', 'open-settings'].includes(kind)),
      false,
    );
    assert.deepEqual(
      desktop.calls.filter(([kind]) => kind === 'drag'),
      [
        ['drag', true],
        ['drag', false],
      ],
    );
    app.advance(1);
    if (id !== 'dragHub') {
      app.fire(id, 'click', { detail: 1 });
      assert.equal(
        desktop.calls.some(([kind]) => ['close', 'open-settings'].includes(kind)),
        true,
      );
    }
  }
});

test('desktop drag suppression catches a final release even without pointermove', async () => {
  const desktop = desktopBridge();
  const app = setup({ desktop });
  await app.flush();
  app.fire('closeFloat', 'pointerdown', { button: 0, pointerId: 3, screenX: 100, screenY: 100 });
  app.fire('closeFloat', 'pointerup', { pointerId: 3, screenX: 130, screenY: 130 });
  app.fire('closeFloat', 'click', { detail: 1 });
  assert.equal(
    desktop.calls.some(([kind]) => kind === 'close'),
    false,
  );
});

test('stationary desktop press retains Logo click and ignores delayed drag messages after release', async () => {
  const desktop = desktopBridge();
  const app = setup({ desktop });
  await app.flush();
  app.fire('logoControl', 'pointerdown', { button: 0, pointerId: 1, screenX: 100, screenY: 100 });
  app.fire('logoControl', 'pointerup', { pointerId: 1, screenX: 102, screenY: 102 });
  desktop.command({ kind: 'drag-moved' });
  app.fire('logoControl', 'click', { detail: 1 });
  app.advance(301);
  await app.flush();
  assert.equal(app.api.state.phase, 'recording');
});
