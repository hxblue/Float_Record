'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const { parseHTML } = require('linkedom');

const { FakeClock } = require('./helpers/fake-clock.cjs');

function noticeFixture(window, document) {
  const clock = new FakeClock();
  const context = vm.createContext({
    window,
    document,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  });
  vm.runInContext(
    fs.readFileSync(path.resolve(__dirname, '../renderer/project-notice.js'), 'utf8'),
    context,
  );
  const banner = new window.ProjectNotice(document.getElementById('notice'));
  return { clock, context, banner };
}

function fixture() {
  const root = path.resolve(__dirname, '..');
  const { window, document } = parseHTML(
    fs.readFileSync(path.join(root, 'renderer/presales.html'), 'utf8'),
  );
  const $ = (id) => document.getElementById(id);
  const first = { id: 'first', number: 'P1', name: '<客户项目>', notes: [], documents: [] };
  const second = { ...first, id: 'second', number: 'P2', name: '另一项目' };
  let current = first;
  let focused;
  const removed = [];
  const calls = [];
  const notices = [];
  let refreshes = 0;
  const dialog = $('deleteProjectDialog');
  dialog.showModal = () => dialog.setAttribute('open', '');
  dialog.close = () => {
    dialog.removeAttribute('open');
    dialog.dispatchEvent(new window.Event('close'));
  };
  $('cancelDeleteProject').focus = () => {
    focused = 'cancel';
  };
  const api = {
    deleteProject: async (value) => {
      calls.push(value);
      return { ok: true };
    },
  };
  const { clock, context, banner } = noticeFixture(window, document);
  vm.runInContext(
    fs.readFileSync(path.join(root, 'renderer/project-deletion.js'), 'utf8'),
    context,
  );
  const view = new window.ProjectDeletion({
    api,
    current: () => current,
    removed: (id) => removed.push(id),
    refresh: async () => {
      refreshes++;
    },
    notice: (message, options) => {
      notices.push(message);
      banner.show(message, options);
    },
  });
  const state = { projects: [first, second], busy: [], recording: false };
  view.install();
  view.render(state);
  return {
    $,
    window,
    view,
    api,
    state,
    dialog,
    first,
    second,
    calls,
    removed,
    notices,
    clock,
    select: (value) => {
      current = value;
    },
    focused: () => focused,
    refreshes: () => refreshes,
  };
}

test('delete confirmation names the selected project safely and cancel does not invoke deletion', () => {
  const f = fixture();
  f.$('deleteProject').click();
  assert.equal(f.dialog.hasAttribute('open'), true);
  assert.equal(f.$('deleteProjectIdentity').textContent, 'P1 · <客户项目>');
  assert.equal(f.$('deleteProjectIdentity').children.length, 0);
  assert.equal(f.focused(), 'cancel');
  assert.match(f.$('deleteProjectScope').textContent, /无法撤销/);
  f.$('cancelDeleteProject').click();
  assert.equal(f.dialog.hasAttribute('open'), false);
  assert.equal(f.calls.length, 0);
  assert.equal(f.$('deleteProject').disabled, false);
});

test('confirmation stays pinned to its original project through selection changes', async () => {
  const f = fixture();
  f.view.open();
  f.select(f.second);
  f.view.render(f.state);
  await f.view.confirm();
  assert.equal(f.calls[0].projectId, f.first.id);
  assert.deepEqual(f.removed, [f.first.id]);
  assert.equal(f.refreshes(), 1);
  assert.equal(f.dialog.hasAttribute('open'), false);
  assert.match(f.notices[0], /录音文件.*保留/);
});

test('successful project deletion shows a banner for three seconds then releases its space', async () => {
  const f = fixture();
  f.view.open();
  await f.view.confirm();
  assert.equal(f.$('notice').hidden, false);
  assert.match(f.$('notice').textContent, /项目已删除.*录音文件.*保留/);
  f.clock.advance(2999);
  assert.equal(f.$('notice').hidden, false);
  f.clock.advance(1);
  assert.equal(f.$('notice').hidden, true);
  assert.equal(f.$('notice').textContent, '');
});

test('pending deletion prevents duplicate requests and closing the dialog by Escape', async () => {
  const f = fixture();
  let release;
  f.api.deleteProject = (value) =>
    new Promise((resolve) => {
      f.calls.push(value);
      release = resolve;
    });
  f.view.open();
  const pending = f.view.confirm();
  await f.view.confirm();
  assert.equal(f.calls.length, 1);
  assert.equal(f.$('cancelDeleteProject').disabled, true);
  const event = new f.window.Event('cancel', { cancelable: true });
  f.dialog.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  release({ ok: true });
  await pending;
  assert.equal(f.dialog.hasAttribute('open'), false);
});

test('a rejected delete keeps the dialog and supports a successful retry', async () => {
  const f = fixture();
  f.api.deleteProject = async () => ({ ok: false, error: '资料正在处理，请稍后重试。' });
  f.view.open();
  await f.view.confirm();
  assert.equal(f.dialog.hasAttribute('open'), true);
  assert.match(f.$('deleteProjectError').textContent, /资料正在处理/);
  assert.equal(f.removed.length, 0);
  assert.equal(f.$('confirmDeleteProject').disabled, false);
  f.api.deleteProject = async () => ({ ok: true });
  await f.view.confirm();
  assert.deepEqual(f.removed, [f.first.id]);
});

test('recording or background processing that starts after confirmation blocks submission', async () => {
  const f = fixture();
  f.view.open();
  for (const update of [
    { recording: true },
    { recording: false, busy: [f.first.id] },
    { busy: [], warning: '档案损坏' },
    { warning: '', projects: [] },
  ]) {
    Object.assign(f.state, update);
    f.view.render(f.state);
    assert.equal(f.$('confirmDeleteProject').disabled, true);
    await f.view.confirm();
  }
  assert.equal(f.calls.length, 0);
});
