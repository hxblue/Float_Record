'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { TaskActions } = require('../desktop/task-actions.cjs');
const { TaskDrafts } = require('../desktop/task-drafts.cjs');

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'float-task-actions-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const store = new TaskDrafts(cwd, path.join(cwd, 'old.json'));
  const draft = store.save({ id: randomUUID(), cwd, body: '草稿', target: { kind: 'new' } });
  return { store, draft };
}

test('a capture appends once, preserves routing, rejects a late autosave and accepts the next edit', (t) => {
  const { store, draft } = fixture(t);
  const capture = randomUUID();
  const appended = store.appendSpeech(draft.id, capture, '继续');
  assert.equal(appended.body, '草稿\n继续');
  assert.deepEqual(appended.target, draft.target);
  assert.equal(store.appendSpeech(draft.id, capture, '继续').body, appended.body);
  assert.throws(() => store.save(draft), { code: 'VOICE_REVISION' });
  store.save({ ...appended, body: '手动改字' });
  assert.equal(store.library().drafts.length, 1);
  const fresh = randomUUID();
  assert.equal(store.appendSpeech(fresh, fresh, '新口述').body, '新口述');
  assert.equal(store.library().drafts.length, 2);
});

test('publication uses the confirmed version, blocks duplicate sends, persists the actual receipt', async (t) => {
  const { store, draft } = fixture(t);
  const session = randomUUID();
  const done = Promise.withResolvers();
  const actions = new TaskActions(
    () => store,
    () => {},
    async (value, report) => {
      assert.equal(value.body, draft.body);
      report(session);
      return done.promise;
    },
  );
  assert.equal((await actions.publish(draft, async () => false)).canceled, true);
  assert.equal(actions.latest(), undefined);
  const sent = actions.publish(draft, async () => true);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  await assert.rejects(
    actions.publish(draft, async () => true),
    /已有任务/,
  );
  assert.equal(actions.latest().session, session);
  const restarted = new TaskActions(
    () => store,
    () => {},
  );
  assert.equal(restarted.latest().status, '结果待核对');
  done.resolve({ reply: '确认收到', session });
  await sent;
  assert.equal(restarted.latest().reply, '确认收到');
  assert.equal(restarted.latest().status, '本轮已完成');
  await assert.rejects(
    actions.publish(draft, async () => {
      store.save({ ...draft, body: '新的想法' });
      return true;
    }),
    /草稿或目标已改变/,
  );
});

test('confirmed busy and uncertain results remain distinct after reopening the panel', async (t) => {
  const { store, draft } = fixture(t);
  const target = { kind: 'existing', id: randomUUID(), title: '原会话' };
  const selected = store.save({ ...draft, target });
  for (const [code, status] of [
    ['THREAD_BUSY', '未投递 · 会话占用'],
    ['OTHER', '执行结果待核对'],
  ]) {
    let calls = 0;
    const actions = new TaskActions(
      () => store,
      () => {},
      async () => {
        calls++;
        throw Object.assign(new Error('测试诊断'), { code });
      },
    );
    await assert.rejects(
      actions.publish(selected, async () => true),
      { code },
    );
    assert.equal(calls, 1);
    const last = new TaskActions(
      () => store,
      () => {},
    ).latest();
    assert.equal(last.status, status);
    assert.equal(last.session, target.id);
    assert.equal(store.library().drafts[0].body, selected.body);
  }
});

test('a queued receipt survives timeout and restart without losing its routing identifiers', async (t) => {
  const { store, draft } = fixture(t);
  const selected = store.save({
    ...draft,
    target: { kind: 'existing', id: randomUUID(), title: '活跃会话' },
  });
  const clientUserMessageId = randomUUID();
  const actions = new TaskActions(
    () => store,
    () => {},
    async (_draft, _report, progress) => {
      progress({
        status: '已排队',
        transport: 'queue',
        clientUserMessageId,
        queuedSubmissionId: 'q1',
      });
      assert.equal(
        new TaskActions(
          () => store,
          () => {},
        ).latest().status,
        '已入队 · 回执待核对',
      );
      throw new Error('等待超时');
    },
  );
  await assert.rejects(
    actions.publish(selected, async () => true),
    /等待超时/,
  );
  const last = actions.latest();
  assert.equal(last.status, '已入队 · 回执待核对');
  assert.equal(last.clientUserMessageId, clientUserMessageId);
  assert.equal(last.queuedSubmissionId, 'q1');
});
