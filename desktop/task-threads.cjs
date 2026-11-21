'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { withCodexServer } = require('./codex-server.cjs');
const { UUID } = require('./task-drafts.cjs');

function workspaceKey(cwd) {
  return path.resolve(cwd.replace(/^\\\\\?\\(?=[a-z]:)/i, '')).toLowerCase();
}

function summarize(thread) {
  if (!UUID.test(thread?.id) || typeof thread.cwd !== 'string' || !path.isAbsolute(thread.cwd)) {
    throw new Error('Codex 返回了无效会话');
  }
  const title = thread.name?.trim() || '未命名 · ' + (thread.preview?.trim() || '无摘要');
  return {
    id: thread.id.toLowerCase(),
    title: title.replace(/\s+/g, ' ').slice(0, 180),
    cwd: thread.cwd,
    updatedAt: thread.updatedAt,
  };
}

function request(method, params) {
  return withCodexServer((rpc) => rpc(method, params));
}

async function findThreads({ cwd, query = '', cursor = null }, rpc = request) {
  if (
    typeof cwd !== 'string' ||
    !path.isAbsolute(cwd) ||
    cwd.length > 32000 ||
    typeof query !== 'string' ||
    query.length > 300 ||
    (cursor !== null && (typeof cursor !== 'string' || cursor.length > 4096))
  ) {
    throw new Error('工作区或会话查询格式无效');
  }
  if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('工作区目录不可用，请重新选择');
  }
  const term = query.trim();
  if (UUID.test(term)) {
    const { thread } = await rpc('thread/read', {
      threadId: term.toLowerCase(),
      includeTurns: false,
    });
    const item = summarize(thread);
    if (item.id !== term.toLowerCase()) {
      throw new Error('返回的会话 ID 与查询不符');
    }
    if (workspaceKey(item.cwd) !== workspaceKey(cwd)) {
      throw new Error('这个会话属于 ' + item.cwd + '，请先切换工作区');
    }
    return { items: [item], nextCursor: null };
  }
  const result = await rpc('thread/list', {
    cwd,
    searchTerm: term || null,
    cursor,
    limit: 30,
    modelProviders: [],
    sourceKinds: ['cli', 'vscode', 'appServer', 'exec'],
    sortKey: 'updated_at',
  });
  const items = result.data
    .map(summarize)
    .filter((item) => workspaceKey(item.cwd) === workspaceKey(cwd));
  return { items, nextCursor: result.nextCursor ?? null };
}

async function loadThreadIndex(cwd, connect = withCodexServer) {
  return connect(async (rpc) => {
    const items = new Map();
    const seen = new Set();
    let cursor = null;
    do {
      const page = await findThreads({ cwd, cursor }, rpc);
      for (const item of page.items) {
        items.set(item.id, item);
      }
      cursor = page.nextCursor;
      if (cursor && seen.has(cursor)) {
        throw new Error('Codex 返回了重复的会话分页，请刷新重试');
      }
      seen.add(cursor);
    } while (cursor);
    return { items: [...items.values()], nextCursor: null };
  });
}

module.exports = { findThreads, loadThreadIndex, workspaceKey };
