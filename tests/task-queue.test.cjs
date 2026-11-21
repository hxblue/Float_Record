'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const { publishConfirmed, sendQueued } = require('../desktop/task-queue.cjs');

const cwd = process.cwd();
const draft = {
  cwd,
  body: '改口：保留旧稿。\n请给方案。',
  target: { kind: 'existing', id: randomUUID() },
};
function harness(overrides = {}) {
  const calls = [],
    changes = [];
  let request;
  async function rpc(method, params) {
    calls.push(method);
    if (overrides[method]) {
      return overrides[method](params, request);
    }
    if (method === 'thread/read') {
      return { thread: { id: draft.target.id, cwd } };
    }
    if (method === 'thread/queue/add') {
      request = params;
      return { queuedSubmission: { ...params, id: 'q1' } };
    }
    throw new Error('unexpected ' + method);
  }
  return { rpc, calls, changes, progress: (update) => changes.push(update) };
}
function busy() {
  throw Object.assign(new Error('held by owner'), { code: 'THREAD_BUSY' });
}

test('confirmed occupied target queues exact text once and correlates the final reply across pages', async () => {
  let reads = 0;
  const h = harness({
    'thread/turns/list': (query, request) => {
      const user = { type: 'userMessage', clientId: request.clientUserMessageId };
      const agent = (text, phase) => ({ type: 'agentMessage', text, phase });
      if (!query.cursor) {
        return {
          data: [
            {
              id: 'unrelated',
              status: 'completed',
              items: [{ ...user, clientId: 'other' }, agent('别的回复', 'final_answer')],
            },
          ],
          nextCursor: 'page2',
        };
      }
      reads++;
      return {
        data: [
          {
            id: 'our-turn',
            status: reads === 1 ? 'inProgress' : 'completed',
            items: [
              user,
              agent('处理中', 'commentary'),
              ...(reads === 1 ? [] : [agent('对应回执', 'final_answer')]),
            ],
          },
        ],
      };
    },
  });
  const result = await sendQueued(draft, h.progress, h.rpc, { sleep: async () => {} });
  assert.deepEqual(result, { turnId: 'our-turn', reply: '对应回执', session: draft.target.id });
  assert.deepEqual(
    h.changes.map((c) => c.status),
    ['正在入队', '已排队', '执行中'],
  );
  assert.equal(h.calls.filter((m) => m === 'thread/queue/add').length, 1);
});

test('only a confirmed existing-target writer conflict may switch from readonly exec to queue', async () => {
  let connections = 0;
  const connect = async () => {
    connections++;
    return 'queued';
  };
  const noop = () => {};
  assert.equal(await publishConfirmed(draft, noop, noop, { execute: busy, connect }), 'queued');
  await assert.rejects(
    publishConfirmed({ ...draft, target: { kind: 'new' } }, noop, noop, { execute: busy, connect }),
    { code: 'THREAD_BUSY' },
  );
  await assert.rejects(
    publishConfirmed(draft, noop, noop, {
      execute: () => {
        throw new Error('结果未知');
      },
      connect,
    }),
    /结果未知/,
  );
  assert.equal(connections, 1);
});

test('mismatched cwd prevents enqueue; ambiguous acknowledgement never results in resubmission', async () => {
  const other = harness({
    'thread/read': () => ({
      thread: { id: draft.target.id, cwd: require('node:path').dirname(cwd) },
    }),
  });
  await assert.rejects(sendQueued(draft, other.progress, other.rpc), { code: 'QUEUE_REJECTED' });
  assert.equal(other.calls.includes('thread/queue/add'), false);
  for (const submit of [
    () => ({ queuedSubmission: { id: 'wrong' } }),
    () => {
      throw new Error('连接中断');
    },
  ]) {
    const h = harness({ 'thread/queue/add': submit });
    await assert.rejects(sendQueued(draft, h.progress, h.rpc));
    assert.deepEqual(h.calls, ['thread/read', 'thread/queue/add']);
    assert.deepEqual(
      h.changes.map((c) => c.status),
      ['正在入队'],
    );
  }
});

test('a projected interruption or a commentary-only turn remains pending until verified', async () => {
  for (const status of ['interrupted', 'completed']) {
    let clock = 0;
    const h = harness({
      'thread/turns/list': (_query, request) => ({
        data: [
          {
            id: 'x',
            status,
            items: [
              { type: 'userMessage', clientId: request.clientUserMessageId },
              { type: 'agentMessage', phase: 'commentary', text: '处理中' },
            ],
          },
        ],
      }),
    });
    const options = {
      now: () => clock,
      sleep: async () => {
        clock += 600000;
      },
    };
    await assert.rejects(sendQueued(draft, h.progress, h.rpc, options), /等待本轮最终回复超时/);
    assert.equal(
      h.changes.some((c) => c.queuedSubmissionId === 'q1'),
      true,
    );
  }
});
