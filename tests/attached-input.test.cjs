'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { AttachedInput } = require('../desktop/attached-input.cjs');
const { Dictation } = require('../desktop/dictation.cjs');
const { place } = require('../desktop/input-popover.cjs');

test('popover fits above a bottom editor and beside a tall editor on a left-hand display', () => {
  const area = { x: -1280, y: 0, width: 1280, height: 800 };
  const bottom = place({ x: -90, y: 700, width: 80, height: 75 }, area);
  assert.equal(bottom.x + bottom.width, 0);
  assert.ok(bottom.y + bottom.height < 700);
  const side = place({ x: -1200, y: 70, width: 410, height: 650 }, area);
  assert.ok(side.x > -790 && side.y === 70);
});

test('input buffers initial PCM and flushes it before finish even when released during ASR startup', async () => {
  const capture = randomUUID();
  const segment = randomUUID();
  const ready = Promise.withResolvers();
  const sent = [];
  const snapshot = { purpose: 'dictation', phase: 'starting', dictationId: capture };
  const dictation = new Dictation({
    session: { snapshot },
    transport: { trusted: () => true },
    tasks: { previewSpeech() {} },
    input: { owns: (id) => id === capture },
    connect: () => ({
      ready: ready.promise,
      push: (bytes) => sent.push(bytes[0]),
      finish: async () => {
        sent.push('end');
        return '原话';
      },
    }),
  });
  const open = dictation.open({}, segment);
  snapshot.phase = 'recording';
  for (const value of [1, 2]) {
    dictation.pcm({}, { id: segment, bytes: Uint8Array.from([value, 0]) });
  }
  snapshot.phase = 'stopping';
  const finish = dictation.finish({}, segment);
  assert.deepEqual(sent, []);
  ready.resolve();
  assert.equal((await open).ok, true);
  assert.equal((await finish).text, '原话');
  assert.deepEqual(sent, [1, 2, 'end']);
});

function fixture(inputEnding = 'direct') {
  const id = randomUUID();
  const events = [];
  const drafts = [];
  const fills = [];
  const helper = {
    command() {},
    async fill(...args) {
      fills.push(args);
      return true;
    },
  };
  const session = { snapshot: { phase: 'idle', inputEnding } };
  const tasks = {
    actions: {
      async organize({ body }) {
        return { body: body + '。' };
      },
    },
    notify() {},
    store: () => ({ appendSpeech: (...entry) => drafts.push(entry) }),
  };
  const input = new AttachedInput({
    session,
    tasks,
    transport: { send: (_win, _channel, value) => events.push(value), broadcast() {} },
  });
  input.helper = helper;
  input.event(helper, 'start', id);
  return { id, input, helper, tasks, fills, drafts, events, session };
}

test('review releases the mic, resumes into the same draft and ignores an obsolete edit', async () => {
  const { input, id, tasks, helper, fills, drafts } = fixture('review');
  const turn = input.capture;
  await input.complete(id, '第一段');
  input.state('idle', id);
  assert.equal(turn.stage, 'review');
  const gate = Promise.withResolvers();
  tasks.actions.organize = () => gate.promise;
  const old = turn.action('organize');
  input.event(helper, 'resume', id);
  await input.complete(id, '第二段');
  input.state('idle', id);
  gate.resolve({ body: '旧的整理结果' });
  await old;
  assert.equal(turn.body, '第一段\n第二段');
  assert.equal(turn.edited, '');
  await turn.action('insert');
  assert.deepEqual(fills, [[id, turn.raw]]);
  assert.deepEqual(drafts, []);
});

test('lost target retains one pending review and a late edit cannot resurrect the popover', async () => {
  const { input, id, helper, tasks, fills, drafts } = fixture('review');
  const turn = input.capture;
  await input.complete(id, '还在想');
  input.state('idle', id);
  const gate = Promise.withResolvers();
  tasks.actions.organize = () => gate.promise;
  const editing = turn.action('organize');
  input.event(helper, 'lost', id);
  input.event(helper, 'lost', id);
  gate.resolve({ body: '迟到结果' });
  await editing;
  assert.equal(input.capture, null);
  assert.deepEqual(fills, []);
  assert.deepEqual(drafts, [[id, id, '还在想']]);
});

test('editing in flight cannot fill a target after an away-and-back window switch', async () => {
  const { id, input, helper, tasks, fills, drafts, events } = fixture();
  const gate = Promise.withResolvers();
  tasks.actions.organize = () => gate.promise;
  const delivery = input.complete(id, '原话');
  assert.equal(delivery, input.complete(id, '重复回调'));
  input.event(helper, 'lost', id);
  gate.resolve({ body: '整理稿' });
  assert.match((await delivery).message, /任务面板/);
  assert.deepEqual(fills, []);
  assert.deepEqual(drafts, [[id, id, '整理稿']]);
  assert.deepEqual(
    events.map((e) => e.kind),
    ['input-start', 'input-stop'],
  );
});

test('interrupted ASR or a disconnected shortcut retains the raw text in its own draft', async () => {
  for (const incomplete of [false, true]) {
    const { id, input, helper, fills, drafts } = fixture();
    if (!incomplete) {
      input.event(helper, 'closed');
    }
    await input.complete(id, '保留这段', incomplete);
    assert.deepEqual(fills, []);
    assert.deepEqual(drafts, [[id, id, '保留这段']]);
  }
});

test('unavailable editor falls back to literal dictation; busy capture rejects unrelated shortcuts', async () => {
  const { id, input, helper, tasks, session, fills, drafts, events } = fixture();
  tasks.actions.organize = async () => {
    throw new Error('offline');
  };
  const result = await input.complete(id, '原话');
  assert.match(result.message, /原话/);
  assert.deepEqual(fills, [[id, '原话']]);
  assert.deepEqual(drafts, []);
  input.state('idle');
  session.snapshot.phase = 'recording';
  input.event(helper, 'start', randomUUID());
  input.event(helper, 'stop', id);
  assert.equal(input.capture, null);
  assert.deepEqual(
    events.map((e) => e.kind),
    ['input-start'],
  );
});
