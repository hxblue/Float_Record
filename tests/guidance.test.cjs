'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const { Guidance } = require('../desktop/guidance.cjs');
const { documentExcerpt, suggestHint } = require('../desktop/presales/guidance-context.cjs');
const { HintEngine } = require('../desktop/presales/hint-engine.cjs');
const { ProjectStore } = require('../desktop/presales/store.cjs');
const { createDesktopSession } = require('../desktop/session-state.cjs');

const DOCUMENT = '项目方案需要进一步核对业务量的峰值口径与统计周期。';
const HINT = '可以确认峰值业务量对应的统计周期吗？';

async function until(check) {
  const deadline = Date.now() + 1500;
  while (!check()) {
    assert(Date.now() < deadline, 'Timed out waiting for deterministic guidance');
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  }
}

function fixture(context, services = {}, enabled = true) {
  const session = createDesktopSession();
  Object.assign(session.snapshot, { phase: 'starting', purpose: 'recording', source: 'all' });
  const project = {
    id: randomUUID(),
    name: '合成项目',
    company: '测试客户',
    documents: [{ version: 1, title: '人工参考稿', content: DOCUMENT }],
  };
  const reports = [];
  const connections = [];
  const guide = new Guidance({
    session,
    transport: { trusted: (event) => event.trusted === true },
    readCapture: () => ({ binding: { guidance: enabled }, project }),
    view: { hide: () => {}, update: (value) => reports.push(structuredClone(value)) },
    services: {
      minimumGapMs: 0,
      configuration: () => ({ asrKey: 'synthetic', cloud: {} }),
      connect(report) {
        const socket = {
          ready: Promise.resolve(),
          pushed: [],
          push(bytes) {
            this.pushed.push(bytes);
          },
          finish: async () => '',
          cancel: () => {},
        };
        connections.push({ report, socket });
        return socket;
      },
      suggest: async (source) => ({ hint: HINT, quote: source.document.content }),
      ...services,
    },
  });
  guide.capture('recording');
  context.after(guide.reset);
  return { guide, session, project, connections, reports, event: { trusted: true } };
}

test('in-call guidance pins the saved document, rejects foreign PCM and does not alter recording state', async (context) => {
  const f = fixture(context);
  const id = randomUUID();
  assert.equal(f.guide.open({ trusted: false }, id).ok, false);
  assert.equal(f.guide.open(f.event, id).enabled, true);
  f.project.documents[0] = { version: 2, title: '新稿', content: '不应切换到此版本。' };
  await Promise.resolve();
  f.session.snapshot.phase = 'recording';
  f.guide.pcm(f.event, { id: randomUUID(), bytes: new Uint8Array(1024) });
  f.guide.pcm({ trusted: false }, { id, bytes: new Uint8Array(1024) });
  assert.equal(f.connections[0].socket.pushed.length, 0);
  f.guide.pcm(f.event, { id, bytes: new Uint8Array(1024) });
  f.connections[0].report({ final: '需要核对当前业务量的峰值。', partial: '' });
  await until(() => f.guide.snapshot.hint === HINT);
  assert.equal(f.guide.snapshot.quote, DOCUMENT);
  assert.equal(f.guide.snapshot.documentVersion, 1);
  assert.equal(f.session.snapshot.phase, 'recording');
  assert.equal(f.guide.end(f.event, { id: randomUUID(), reason: 'ended' }).ok, true);
  assert(f.guide.segment);
  f.guide.end(f.event, { id, reason: 'paused' });
  assert.equal(f.guide.segment, null);
  assert.equal(f.guide.snapshot.status, 'paused');
});

test('disabled guidance and task dictation open no speech connection', (context) => {
  const f = fixture(context, {}, false);
  assert.equal(f.guide.open(f.event, randomUUID()).enabled, false);
  assert.equal(f.connections.length, 0);
  f.guide.capture('dictation');
  f.session.snapshot.purpose = 'dictation';
  assert.equal(f.guide.open(f.event, randomUUID()).ok, false);
});

test('slow connections have a bounded early queue and failures preserve the recording', (context) => {
  const deferred = Promise.withResolvers();
  const f = fixture(context, {
    connect: () => ({
      ready: deferred.promise,
      push: () => assert.fail('not ready'),
      cancel: () => deferred.reject(new Error('closed')),
    }),
  });
  const id = randomUUID();
  assert.equal(f.guide.open(f.event, id).enabled, true);
  f.session.snapshot.phase = 'recording';
  for (let index = 0; index < 21; index++) {
    f.guide.pcm(f.event, { id, bytes: new Uint8Array(8192) });
  }
  assert.equal(f.guide.segment, null);
  assert.equal(f.guide.snapshot.status, 'unavailable');
  assert.equal(f.session.snapshot.phase, 'recording');
});

test('connection creation failure does not prevent pause, cleanup or local recording', (context) => {
  const f = fixture(context, {
    connect: () => {
      throw new Error('synthetic connection failure');
    },
  });
  assert.equal(f.guide.open(f.event, randomUUID()).ok, false);
  assert.equal(f.guide.segment, null);
  f.session.snapshot.phase = 'recording';
  assert.doesNotThrow(() => f.guide.phase('paused'));
  assert.equal(f.session.snapshot.phase, 'recording');
});

test('hint requests coalesce ongoing speech instead of starving suggestions', async (context) => {
  const first = Promise.withResolvers();
  let calls = 0;
  let firstSignal;
  const states = [];
  const engine = new HintEngine({}, {}, (state) => states.push(state), {
    minimumGapMs: 0,
    suggest: async (_source, conversation, _cloud, signal) => {
      calls++;
      if (calls === 1) {
        firstSignal = signal;
        return first.promise;
      }
      assert.match(conversation.recent, /统计周期/);
      return { hint: '补充统计周期', quote: DOCUMENT };
    },
  });
  context.after(() => engine.close());
  engine.observe('当前交流需要确认业务量。');
  await until(() => calls === 1);
  engine.observe('当前交流需要确认业务量和统计周期。');
  assert.equal(firstSignal.aborted, false);
  first.resolve({ hint: HINT, quote: DOCUMENT });
  await until(() => states.some((state) => state.hint === '补充统计周期'));
  assert.equal(calls, 2);
});

test('paused or ended guidance cannot publish late model output', async (context) => {
  const result = Promise.withResolvers();
  let started = false;
  const states = [];
  const engine = new HintEngine({}, {}, (state) => states.push(state), {
    minimumGapMs: 0,
    suggest: () => {
      started = true;
      return result.promise;
    },
  });
  context.after(() => engine.close());
  engine.observe('先确认方案中的峰值口径。');
  await until(() => started);
  engine.pause();
  result.resolve({ hint: '不能出现的晚到建议', quote: DOCUMENT });
  await new Promise((resolve) => {
    setTimeout(resolve, 10);
  });
  assert.equal(engine.hint, '');
  assert(!states.some((state) => state.hint));
});

test('document references must be verbatim and long-document excerpts stay bounded', async () => {
  const content = '背景资料。'.repeat(3000) + '\n' + DOCUMENT;
  const excerpt = documentExcerpt(content, '确认峰值口径统计周期');
  assert(excerpt.truncated);
  assert(excerpt.content.length < 12000);
  assert(excerpt.content.includes(DOCUMENT));
  const source = { name: '测试', company: '测试客户', document: { content, version: 1 } };
  const signal = new AbortController().signal;
  const conversation = { recent: '确认峰值口径统计周期', previousHint: '' };
  await assert.rejects(
    suggestHint(source, conversation, {}, signal, async () => ({
      hint: HINT,
      quote: '凭空生成的性能与确认要求。',
    })),
    /依据未通过/,
  );
  const result = await suggestHint(source, conversation, {}, signal, async () => ({
    hint: HINT,
    quote: DOCUMENT,
  }));
  assert.equal(result.quote, DOCUMENT);
});

test('guidance cannot be enabled without a saved document', () => {
  const store = Object.create(ProjectStore.prototype);
  store.get = () => ({ documents: [] });
  assert.throws(
    () => store.bind({ projectId: randomUUID(), kind: 'customer', guidance: true }),
    /先填写并保存/,
  );
  assert.throws(
    () => store.bind({ projectId: randomUUID(), kind: 'customer', guidance: 'yes' }),
    /选项无效/,
  );
});

test('a new unguided capture clears the previous call context and suggestion', async (context) => {
  const f = fixture(context);
  f.guide.open(f.event, randomUUID());
  await Promise.resolve();
  f.session.snapshot.phase = 'recording';
  f.connections[0].report({ final: '确认本次业务量的峰值口径。' });
  await until(() => f.guide.snapshot.hint === HINT);
  f.guide.readCapture = () => null;
  f.guide.capture('recording');
  assert.equal(f.guide.snapshot.status, 'ended');
  assert.equal(f.guide.snapshot.hint, '');
  assert.equal(f.guide.snapshot.projectId, undefined);
  assert.equal(f.guide.context, null);
});
