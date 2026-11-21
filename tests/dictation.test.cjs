'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { SpeechSegment } = require('../desktop/stream-asr.cjs');
const { desktopBridge, setup } = require('./helpers/renderer-host.cjs');

test('left ring hover and keyboard focus share the center preview; meeting capture locks dictation', async () => {
  const desktop = desktopBridge();
  const app = setup({ desktop });
  await app.flush();
  const hub = app.$('floatModule');
  for (const [id, side, icon] of [
    ['taskDictate', 'leftUpper', 'dictate'],
    ['taskDrafts', 'leftMiddle', 'drafts'],
    ['taskActivity', 'leftLower', 'activity'],
  ]) {
    app.fire(id, 'focus');
    assert.equal(hub.dataset.preview, icon);
    assert.equal(hub.dataset.previewSide, side);
    app.fire(id, 'blur');
    assert.equal(hub.dataset.preview, '');
  }
  app.fire('taskDrafts', 'focus');
  app.fire('taskActivity', 'pointerenter');
  assert.equal(hub.dataset.preview, 'activity');
  app.fire('taskActivity', 'pointerleave');
  assert.equal(hub.dataset.preview, 'drafts');
  app.fire('taskDrafts', 'blur');
  await app.api.startRecording();
  app.fire('taskDictate', 'pointerenter');
  app.fire('taskDictate', 'click');
  assert.equal(app.api.state.phase, 'recording');
  assert.equal(hub.dataset.preview, '');
});

test('cloud failure before recording restores idle and never acquires the microphone', async () => {
  const desktop = desktopBridge();
  desktop.startDictation = async () => ({ ok: false, error: '测试连接失败' });
  const app = setup({ desktop });
  await app.flush();
  app.fire('taskDictate', 'click');
  await app.flush();
  assert.equal(app.api.state.phase, 'idle');
  assert.equal(app.tracks.length, 0);
  assert.match(app.$('toast').textContent, /测试连接失败/);
});

test('a dropped stream keeps the last readable text for the editable draft', async () => {
  const app = setup();
  const state = { dictationId: randomUUID() };
  let saved;
  const task = new app.sandbox.window.FloatRecord.Dictation({
    $: app.$,
    state,
    desktop: {
      startDictation: async () => ({ ok: true }),
      endDictation: async () => ({ ok: false, error: '连接中断' }),
      saveDictation: async (value) => {
        saved = value;
        return { ok: true };
      },
    },
  });
  task.begin();
  await task.open();
  task.caption({ id: task.segment.id, final: '已确认。', partial: '还在说' });
  const notice = await task.complete();
  assert.match(notice, /连接中断/);
  assert.equal(saved.body, '已确认。还在说');
  assert.equal(saved.id, state.dictationId);
});

test('real protocol deduplicates final segments and ignores stale task IDs', async () => {
  const socket = { send() {}, close() {} };
  const updates = [];
  const service = new SpeechSegment(socket, (change) => updates.push(change));
  const deliver = (event, sentence, taskId = service.taskId) =>
    socket.onmessage({
      data: JSON.stringify({
        header: { task_id: taskId, event },
        payload: { output: { sentence } },
      }),
    });
  deliver('task-started');
  await service.ready;
  deliver('result-generated', { text: '草', sentence_end: false, begin_time: 0 });
  const final = { text: '草稿。', sentence_end: true, begin_time: 0 };
  deliver('result-generated', final);
  deliver('result-generated', final);
  deliver('result-generated', { ...final, text: '其他录音' }, 'stale');
  const done = service.finish();
  deliver('task-finished');
  assert.equal(await done, '草稿。');
  assert.equal(updates.length, 3);
});
