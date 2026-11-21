'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

test('organize follows its draft, can be undone, and a late result preserves newer words', async () => {
  const window = {};
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../renderer/task-edit-actions.js'), 'utf8'),
    { window },
  );
  const buttons = new Map();
  const draft = { id: 'first', body: '原稿' };
  let active = draft;
  let pending = Promise.withResolvers();
  let warning;
  const actions = new window.TaskEditActions({
    ui: (id) => {
      buttons.set(id, {});
      return buttons.get(id);
    },
    api: { organizeTask: () => pending.promise },
    current: () => active,
    speaking: () => false,
    changed: () => {},
    paint: () => {},
    flush: () => {},
    unsaved: () => false,
    warn: (text) => {
      warning = text;
    },
    clear: () => {},
  });
  const first = actions.organize();
  active = { id: 'second', body: '另一份' };
  pending.resolve({ ok: true, body: '整理稿' });
  await first;
  assert.equal(active.body, '另一份');
  assert.equal(draft.body, '整理稿');
  active = draft;
  buttons.get('undoOrganize').onclick();
  assert.equal(draft.body, '原稿');
  pending = Promise.withResolvers();
  const second = actions.organize();
  draft.body = '刚补充的内容';
  pending.resolve({ ok: true, body: '过期整理' });
  await second;
  assert.equal(draft.body, '刚补充的内容');
  assert.match(warning, /最新草稿/);
});
