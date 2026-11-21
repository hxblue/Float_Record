'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');

const { dispatch } = require('../desktop/task-dispatch.cjs');

const id = randomUUID();
const draft = { cwd: process.cwd(), target: { kind: 'existing', id }, body: 'test' };
const conflict =
  'Error: thread/resume: thread/resume failed: thread ' +
  id +
  ' already has an active writer (code -32600)';
const started = { type: 'thread.started', thread_id: id };

function run({ events = [], stderr = '', exit = 1 }) {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  });
  setImmediate(() => {
    for (const event of events) {
      child.stdout.write(JSON.stringify(event) + '\n');
    }
    child.stdout.end();
    child.stderr.end(stderr);
    child.emit('close', exit, null);
  });
  return dispatch(
    draft,
    () => {},
    () => child,
  );
}

test('exec resume refusing the selected writer before thread start is a confirmed non-delivery', async () => {
  await assert.rejects(run({ stderr: 'startup warning\n' + conflict }), {
    code: 'THREAD_BUSY',
    message: /未投递/,
  });
});

test('another thread, a warning or a conflict after thread start cannot prove non-delivery', async () => {
  for (const fixture of [
    { stderr: conflict.replace(id, randomUUID()) },
    { stderr: 'WARN ' + conflict },
    { stderr: conflict, events: [started] },
    { events: [started, { type: 'turn.started' }], exit: 0 },
  ]) {
    await assert.rejects(
      run(fixture),
      (error) => error.code !== 'THREAD_BUSY' && /退出码|完成事件/.test(error.message),
    );
  }
});

test('transient connection errors and stderr do not invalidate a subsequent complete receipt', async () => {
  const result = await run({
    stderr: conflict,
    exit: 0,
    events: [
      { type: 'error', message: 'Reconnecting...' },
      started,
      { type: 'turn.started' },
      { type: 'item.completed', item: { type: 'agent_message', text: '完成' } },
      { type: 'turn.completed' },
    ],
  });
  assert.deepEqual(result, { session: id, reply: '完成' });
});
