'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { TaskDrafts } = require('../desktop/task-drafts.cjs');

test('old drafts are readable and independently editable; saved destinations survive restart', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fr-task-drafts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const legacy = path.join(root, 'drafts.json');
  const id = randomUUID();
  const source = JSON.stringify({
    drafts: { [id]: { body: '原稿', time: 12 } },
    last: { reply: '原始回复' },
  });
  fs.writeFileSync(legacy, source);
  const store = new TaskDrafts(root, legacy);
  const old = store.library().drafts[0];
  assert.equal(old.body, '原稿');
  assert.equal(store.library().last.reply, '原始回复');
  const revised = {
    ...old,
    body: '已修改',
    title: '单独命名',
    cwd: root,
    target: { kind: 'existing', id: randomUUID(), title: '同名目标' },
  };
  store.save(revised);
  store.save(revised);
  const reopened = new TaskDrafts(root, legacy).library();
  assert.equal(reopened.drafts.length, 1);
  assert.equal(reopened.drafts[0].title, '单独命名');
  assert.equal(store.appendSpeech(id, randomUUID(), '续写').title, '单独命名');
  assert.deepEqual(reopened.drafts[0].target, revised.target);
  assert.equal(fs.readFileSync(legacy, 'utf8'), source);
  assert.throws(() => store.save({ ...old, id: '../invalid' }));
  fs.writeFileSync(store.file, '{');
  assert.throws(() => store.save(old));
  assert.equal(fs.readFileSync(store.file, 'utf8'), '{');
});

test('deletion survives restart and late saves while retaining legacy sources and replies', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fr-task-delete-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const legacy = path.join(root, 'legacy.json');
  const ids = Array.from({ length: 4 }, () => randomUUID());
  const source = JSON.stringify({
    drafts: Object.fromEntries(ids.slice(0, 2).map((id) => [id, { body: '原稿', time: 10 }])),
  });
  fs.writeFileSync(legacy, source);
  const store = new TaskDrafts(root, legacy);
  const draft = { id: ids[1], cwd: '', body: '本地稿', target: null };
  for (const id of ids.slice(1)) {
    store.save({ ...draft, id });
  }
  store.saveActivity({ draftId: ids[2], reply: '已发布的回复' });
  for (const id of ids.slice(0, 3)) {
    store.remove(id);
    store.remove(id);
    assert.throws(() => store.save({ ...draft, id }), { code: 'DRAFT_DELETED' });
    assert.throws(() => store.appendSpeech(id, randomUUID(), '迟到的口述'), /已删除/);
  }
  const reopened = new TaskDrafts(root, legacy);
  assert.deepEqual(
    reopened.library().drafts.map((row) => row.id),
    [ids[3]],
  );
  assert.deepEqual(reopened.local().deletedDraftIds, ids.slice(0, 3));
  assert.equal(reopened.local().last.reply, '已发布的回复');
  assert.equal(fs.readFileSync(legacy, 'utf8'), source);
});
