'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { QueueReceipt } = require('../desktop/queue-receipt.cjs');

function line(payload) {
  return JSON.stringify({ type: 'event_msg', payload }) + '\n';
}
const user = (client, turn) => ({
  type: 'item_completed',
  thread_id: 'thread',
  turn_id: turn,
  item: { type: 'UserMessage', client_id: client },
});
const final = (turn, reply) => ({
  type: 'task_complete',
  turn_id: turn,
  last_agent_message: reply,
});

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fr-receipt-'));
  const file = path.join(root, 'synthetic.jsonl');
  await fs.writeFile(file, line(user('client', 'old')) + line(final('old', '旧回复')) + 'partial');
  const tail = await QueueReceipt.open({ id: 'thread', path: file }, 'client');
  t.after(async () => {
    await tail.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  await fs.appendFile(file, '-end\n');
  return { tail, append: (bytes) => fs.appendFile(file, bytes) };
}

test('incremental receipt binds the exact client and terminal turn, including split UTF-8', async (t) => {
  const { tail, append } = await fixture(t);
  await append(
    line(user('other', 'B')) +
      line({ ...user('client', 'bad'), thread_id: 'foreign' }) +
      line(final('bad', '无关')) +
      line(user('client', 'A')) +
      line({
        type: 'item_completed',
        turn_id: 'A',
        item: { type: 'AgentMessage', phase: 'commentary', content: [{ text: '进度' }] },
      }) +
      line(final('B', '另一个回复')),
  );
  assert.equal(await tail.read(), null);
  assert.equal(tail.turnId, 'A');
  const bytes = Buffer.from(line(final('A', '最终回复')));
  const split = bytes.indexOf(Buffer.from('最')) + 1;
  await append(bytes.subarray(0, split));
  assert.equal(await tail.read(), null);
  await append(bytes.subarray(split));
  assert.deepEqual(await tail.read(), { session: 'thread', turnId: 'A', reply: '最终回复' });
});
test('only a matching owner interruption closes the selected turn', async (t) => {
  const { tail, append } = await fixture(t);
  await append(line(user('client', 'A')) + line({ type: 'turn_aborted', turn_id: 'other' }));
  assert.equal(await tail.read(), null);
  await append(line({ type: 'turn_aborted', turn_id: 'A' }));
  await assert.rejects(tail.read(), { code: 'QUEUE_TURN_FAILED' });
});
