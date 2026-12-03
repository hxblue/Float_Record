'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const { parseHTML } = require('linkedom');

function fixture() {
  const root = path.join(__dirname, '..');
  const { document } = parseHTML(
    fs.readFileSync(path.join(root, 'renderer', 'task-panel.html'), 'utf8'),
  );
  const ui = (id) => document.getElementById(id);
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'renderer/task-workspaces.js'), 'utf8'), {
    document,
    window,
  });
  vm.runInNewContext(fs.readFileSync(path.join(root, 'renderer/task-target.js'), 'utf8'), {
    document,
    window,
  });
  const work = [];
  const calls = [];
  const api = {
    taskThreads: (request) =>
      new Promise((resolve) => {
        calls.push(request);
        work.push(resolve);
      }),
    taskWorkspace: async () => ({ ok: true, cwd: path.dirname(root) }),
  };
  const draft = { body: '保留正文', cwd: root, target: { kind: 'new' } };
  const target = new window.TaskTarget({
    ui,
    api,
    current: () => draft,
    changed: () => {},
    warn: assert.fail,
  });
  return { target, draft, work, ui, calls, api };
}

test('workspace prefetch is shared, filters names and paths locally and refresh preserves the draft', async () => {
  const { target, draft, ui, api } = fixture();
  target.reset();
  const picker = target.workspacePicker;
  let reads = 0;
  const load = Promise.withResolvers();
  api.taskWorkspace = () => {
    reads++;
    return load.promise;
  };
  const initial = picker.refresh();
  ui('workspace').click();
  const item = { cwd: path.join(draft.cwd, '工程'), name: '自定义项目名' };
  load.resolve({ ok: true, items: [item] });
  await initial;
  for (const term of [item.name, '工程']) {
    ui('workspaceSearch').value = term;
    ui('workspaceSearch').oninput();
    assert.equal(ui('workspaceRows').children.length, 1);
  }
  ui('workspaceRows').firstChild.click();
  assert.equal(draft.cwd, item.cwd);
  assert.equal(draft.target, null);
  assert.equal(draft.body, '保留正文');
  ui('workspace').click();
  assert.equal(reads, 1);
  api.taskWorkspace = async () => ({ ok: false, error: '暂时不可用' });
  await ui('refreshWorkspaces').onclick();
  assert.equal(ui('workspaceStatus').textContent, '暂时不可用');
  assert.equal(ui('workspaceRows').children.length, 2);
  api.taskWorkspace = async () => ({ ok: true, items: [{ ...item, name: '更新后的名称' }] });
  await ui('refreshWorkspaces').onclick();
  assert.equal(ui('workspaceName').textContent, '更新后的名称');
});

test('a late lookup cannot select a thread after switching drafts or workspaces', async () => {
  const { target, draft, work, ui } = fixture();
  target.reset();
  const oldRequest = target.lookup();
  await target.folder();
  work.shift()({ ok: true, items: [{ title: '旧会话' }], nextCursor: null });
  await oldRequest;
  assert.equal(draft.body, '保留正文');
  assert.equal(draft.target, null);
  assert.equal(ui('results').children.length, 0);
  const failed = target.lookup();
  work.shift()({ ok: false, error: '当前查询失败' });
  await failed;
  assert.equal(ui('searchStatus').textContent, '当前查询失败');
  const retry = target.lookup();
  work.shift()({ ok: true, items: [], nextCursor: null });
  await retry;
  assert.match(ui('searchStatus').textContent, /没有匹配/);
});

test('prefetch, reopen, title filtering, pagination and cached IDs share one workspace load', async () => {
  const { target, work, ui, calls } = fixture();
  const items = Array.from({ length: 35 }, (_, n) => ({
    id: 'aaaaaaaa-bbbb-cccc-dddd-' + String(n).padStart(12, '0'),
    title: '例子 ' + n,
    updatedAt: 1,
  }));
  target.reset();
  assert.equal(calls[0].index, true);
  const opened = target.lookup();
  target.searchMode(false);
  const reopened = target.lookup();
  work.shift()({ ok: true, items, nextCursor: null });
  await Promise.all([opened, reopened]);
  assert.equal(ui('results').children.length, 30);
  await target.lookup(true);
  assert.equal(ui('results').children.length, 35);
  target.reset();
  ui('search').value = '例子 34';
  await ui('search').oninput();
  assert.equal(ui('results').children.length, 1);
  ui('search').value = items[34].id.toUpperCase();
  await target.lookup();
  assert.equal(ui('results').firstChild.title.split('\n')[1], items[34].id);
  assert.equal(calls.length, 1);
  ui('search').value = '例子';
  const refreshed = ui('refreshThreads').onclick();
  assert.equal(calls.length, 2);
  work.shift()({ ok: true, items: Object.freeze([]) });
  await refreshed;
  assert.equal(ui('results').children.length, 0);
  ui('search').value = items[0].id;
  const exact = target.lookup();
  const repeated = target.lookup();
  assert.equal(calls.length, 3);
  assert.equal(calls.at(-1).query, items[0].id);
  work.shift()({ ok: true, items: [items[0]] });
  await Promise.all([exact, repeated]);
  await target.lookup();
  assert.equal(ui('results').children.length, 1);
  assert.equal(calls.length, 3);
});
