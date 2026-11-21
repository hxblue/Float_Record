'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { test } = require('node:test');

const { findThreads, loadThreadIndex } = require('../desktop/task-threads.cjs');

const cwd = process.cwd();
const item = { id: randomUUID(), cwd, name: '检查录音', updatedAt: 1700000000 };
test('name lookup scopes and pages results, keeps duplicate names and unnamed previews', async () => {
  const other = { ...item, id: randomUUID(), name: null, preview: ' 测试\n片段 ' };
  const match = await findThreads({ cwd, query: '检查', cursor: 'page' }, (method, params) => {
    assert.equal(method, 'thread/list');
    assert.equal(params.cwd, cwd);
    assert.equal(params.searchTerm, '检查');
    assert.equal(params.cursor, 'page');
    assert.ok(params.sourceKinds.includes('exec'));
    return {
      data: [item, { ...item, id: randomUUID() }, other, { ...item, cwd: path.dirname(cwd) }],
      nextCursor: 'next',
    };
  });
  assert.equal(match.nextCursor, 'next');
  assert.equal(match.items.length, 3);
  assert.equal(match.items[0].title, match.items[1].title);
  assert.notEqual(match.items[0].id, match.items[1].id);
  assert.equal(match.items[2].title, '未命名 · 测试 片段');
});

test('full ID reads only metadata and rejects another workspace or another returned ID', async () => {
  const read = (thread) => (method, params) => {
    assert.equal(method, 'thread/read');
    assert.deepEqual(params, { threadId: item.id, includeTurns: false });
    return { thread };
  };
  const args = { cwd, query: item.id };
  assert.equal((await findThreads(args, read(item))).items[0].id, item.id);
  await assert.rejects(findThreads(args, read({ ...item, cwd: path.dirname(cwd) })), /属于/);
  await assert.rejects(findThreads(args, read({ ...item, id: randomUUID() })), /不符/);
  await assert.rejects(findThreads({ ...args, cwd: 'relative' }, read(item)), /无效/);
});

test('a workspace index reads every page through one connection and deduplicates IDs', async () => {
  let connections = 0;
  const cursors = [];
  const other = { ...item, id: randomUUID() };
  const index = await loadThreadIndex(cwd, (run) => {
    connections++;
    return run((_method, params) => {
      cursors.push(params.cursor);
      return params.cursor
        ? { data: [item, other], nextCursor: null }
        : { data: [item], nextCursor: 'next' };
    });
  });
  assert.equal(connections, 1);
  assert.deepEqual(cursors, [null, 'next']);
  assert.deepEqual(
    index.items.map((thread) => thread.id),
    [item.id, other.id],
  );
  await assert.rejects(
    loadThreadIndex(cwd, (run) => run(() => ({ data: [], nextCursor: 'loop' }))),
    /重复的会话分页/,
  );
});
