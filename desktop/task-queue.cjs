'use strict';

const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const { withCodexServer } = require('./codex-server.cjs');
const { QueueReceipt } = require('./queue-receipt.cjs');
const { dispatch } = require('./task-dispatch.cjs');
const { workspaceKey } = require('./task-threads.cjs');

function rejected(message) {
  return Object.assign(new Error(message), { code: 'QUEUE_REJECTED' });
}

// Find only the turn containing our submitted user item. Other turns can finish while this one waits.
async function findTurn(rpc, { target, clientId, since }, remaining) {
  let cursor = null;
  do {
    const page = await rpc('thread/turns/list', {
      threadId: target,
      itemsView: 'full',
      sortDirection: 'desc',
      limit: 5,
      cursor,
    });
    const turn = page.data.find((t) =>
      t.items.some((item) => item.type === 'userMessage' && item.clientId === clientId),
    );
    if (turn) {
      return turn;
    }
    const oldest = page.data.at(-1)?.startedAt;
    if (!page.data.length || (oldest && oldest < since)) {
      break;
    }
    if (cursor && cursor === page.nextCursor) {
      throw new Error('会话历史分页未前进');
    }
    cursor = page.nextCursor;
  } while (cursor && remaining());
  return null;
}

async function waitForQueuedTurn(
  rpc,
  submission,
  progress,
  { now = Date.now, sleep = delay } = {},
) {
  const { target } = submission;
  let tail = submission.tail;
  const deadline = now() + 600000;
  let announced;
  while (now() < deadline) {
    if (tail) {
      let result;
      try {
        result = await tail.read();
      } catch (error) {
        if (error.code === 'QUEUE_TURN_FAILED') {
          throw error;
        }
        // A rotated or unreadable rollout can still be looked up by structured client ID.
        tail = null;
      }
      if (result) {
        return result;
      }
      if (tail) {
        if (tail.turnId && tail.turnId !== announced) {
          announced = tail.turnId;
          progress({ status: '执行中', turnId: announced });
        }
        await sleep(750);
        continue;
      }
    }
    const turn = await findTurn(rpc, submission, () => now() < deadline);
    if (turn) {
      if (turn.id !== announced) {
        announced = turn.id;
        progress({ status: '执行中', turnId: turn.id });
      }
      if (turn.status === 'completed') {
        const last = turn.items.findLast(
          (i) => i.type === 'agentMessage' && i.phase === 'final_answer' && i.text?.trim(),
        );
        if (last) {
          return { session: target, reply: last.text, turnId: turn.id };
        }
      }
      // A different app-server can project a still-running turn as interrupted.
      if (turn.status === 'failed' && turn.error?.message) {
        throw Object.assign(new Error(turn.error?.message || '目标会话的本轮已中断'), {
          code: 'QUEUE_TURN_FAILED',
        });
      }
    }
    await sleep(1500);
  }
  throw new Error('已入队，等待本轮最终回复超时。请在原会话核对。');
}

async function sendQueued(draft, progress, rpc, options) {
  const target = draft.target.id,
    clientId = randomUUID();
  const since = Math.floor(Date.now() / 1000) - 2;
  let thread;
  try {
    ({ thread } = await rpc('thread/read', { threadId: target, includeTurns: false }));
  } catch (error) {
    throw rejected('尚未入队，无法核对目标会话：' + error.message);
  }
  if (
    thread?.id !== target ||
    typeof thread.cwd !== 'string' ||
    workspaceKey(thread.cwd) !== workspaceKey(draft.cwd)
  ) {
    throw rejected('工作区与目标会话不一致，请重新选择会话');
  }
  let tail;
  try {
    tail = await QueueReceipt.open(thread, clientId);
  } catch (error) {
    if (!['ENOENT', 'EACCES', 'EPERM', 'EBUSY'].includes(error.code)) {
      throw error;
    }
  }
  try {
    return await enqueueAndWait({ draft, target, clientId, since, tail }, progress, rpc, options);
  } finally {
    await tail?.close();
  }
}

async function enqueueAndWait(submission, progress, rpc, options) {
  const { draft, target, clientId } = submission;
  progress({ status: '正在入队', clientUserMessageId: clientId, transport: 'queue' });
  let response;
  try {
    response = await rpc('thread/queue/add', {
      threadId: target,
      clientUserMessageId: clientId,
      input: [{ type: 'text', text: draft.body }],
    });
  } catch (error) {
    if (error.code === 'CODEX_RPC_REJECTED') {
      throw rejected('Codex 拒绝入队：' + error.message);
    }
    throw error;
  }
  const ack = response?.queuedSubmission;
  if (
    typeof ack?.id !== 'string' ||
    !ack.id ||
    ack.clientUserMessageId !== clientId ||
    ack.input?.length !== 1 ||
    ack.input[0]?.type !== 'text' ||
    ack.input[0].text !== draft.body
  ) {
    throw new Error('入队回执与提交内容不匹配，请在原会话核对。');
  }
  progress({ status: '已排队', queuedSubmissionId: ack.id });
  return waitForQueuedTurn(rpc, submission, progress, options);
}

async function publishConfirmed(
  draft,
  report,
  progress,
  { execute = dispatch, connect = withCodexServer } = {},
) {
  try {
    return await execute(draft, report);
  } catch (error) {
    // Only this precise CLI refusal proves that a second delivery is safe.
    if (draft.target.kind !== 'existing' || error.code !== 'THREAD_BUSY') {
      throw error;
    }
  }
  return connect((rpc) => sendQueued(draft, progress, rpc));
}

module.exports = { publishConfirmed, sendQueued };
