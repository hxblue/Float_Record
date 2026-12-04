'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { archiveRecording, originalPath } = require('../desktop/presales/archive.cjs');
const { pcmData, prepareRecording, wavBytes } = require('../desktop/presales/audio.cjs');
const { documentInput, resolveDraft, reviseDocument } = require('../desktop/presales/document.cjs');
const { ProjectJobs } = require('../desktop/presales/jobs.cjs');
const { ProjectStore } = require('../desktop/presales/store.cjs');

function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'float-presales-'));
  context.after(() => {
    assert.equal(path.dirname(directory), os.tmpdir());
    assert(path.basename(directory).startsWith('float-presales-'));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const store = new ProjectStore(directory);
  const projectId = store.create({
    number: 'P1',
    company: '测试客户',
    name: '录音更新',
    owner: '测试',
  });
  const sourcePath = path.join(directory, 'synthetic.wav');
  fs.writeFileSync(sourcePath, wavBytes(Buffer.alloc(32000)));
  return { directory, store, projectId, sourcePath };
}

async function idle(jobs, projectId) {
  while (jobs.running.has(projectId)) {
    await jobs.running.get(projectId).completion;
  }
}

test('project archive retains original audio, deduplicates capture IDs and survives cache deletion', async (context) => {
  const f = fixture(context);
  const id = randomUUID();
  const options = { ...f, id, kind: 'internal' };
  await archiveRecording(options);
  await archiveRecording(options);
  const recording = f.store.get(f.projectId).recordings[0];
  fs.unlinkSync(f.sourcePath);
  assert.equal(f.store.get(f.projectId).recordings.length, 1);
  assert.equal(
    pcmData(fs.readFileSync(originalPath(f.directory, f.projectId, recording))).length,
    32000,
  );
  const reopened = new ProjectStore(f.directory);
  assert.equal(reopened.get(f.projectId).recordings[0].status, 'failed');
  assert.match(reopened.get(f.projectId).recordings[0].error, /中断/);
});

test('failed document generation preserves manual baseline and resumes without repeating ASR', async (context) => {
  const f = fixture(context);
  let asrCalls = 0;
  let fail = true;
  f.store.saveDocument(
    f.projectId,
    { title: '人工稿', content: '需保留人工资料。', summary: '初稿', origin: 'manual' },
    0,
  );
  const services = {
    configuration: () => ({ asrKey: 'synthetic', cloud: {} }),
    transcribe: async () => {
      asrCalls++;
      return '保留项目文档版本。';
    },
    revise: async (project) => {
      assert.equal(documentInput(project).currentDocument.content, '需保留人工资料。');
      if (fail) {
        throw new Error('synthetic cloud failure');
      }
      return resolveDraft(project, documentInput(project).records, {
        title: '项目文档',
        content: '需保留人工资料。\n保留项目文档版本。',
        summary: '补充版本要求',
        evidence: [{ ref: 'R1', sentence: 1 }],
      });
    },
  };
  const jobs = new ProjectJobs(f.store, () => {}, services);
  context.after(() => jobs.close());
  const id = randomUUID();
  assert.equal(
    (await jobs.accept({ path: f.sourcePath }, { projectId: f.projectId, kind: 'internal' }, id))
      .status,
    'queued',
  );
  await idle(jobs, f.projectId);
  assert.equal(f.store.get(f.projectId).recordings[0].status, 'failed');
  assert.equal(f.store.get(f.projectId).notes[0].kind, 'internal');
  assert.equal(f.store.get(f.projectId).documents.length, 1);
  fail = false;
  jobs.retry(f.projectId, id);
  await idle(jobs, f.projectId);
  assert.equal(asrCalls, 1);
  assert.equal(f.store.get(f.projectId).documents.length, 2);
  assert.equal(f.store.get(f.projectId).documents[0].content, '需保留人工资料。');
  assert.equal(f.store.get(f.projectId).recordings[0].status, 'done');
});

test('cancellation discards a late ASR result and preserves original recording for retry', async (context) => {
  const f = fixture(context);
  let release;
  let started;
  const ready = new Promise((resolve) => {
    started = resolve;
  });
  const jobs = new ProjectJobs(f.store, () => {}, {
    configuration: () => ({ asrKey: 'synthetic', cloud: {} }),
    transcribe: () =>
      new Promise((resolve) => {
        release = resolve;
        started();
      }),
  });
  context.after(() => jobs.close());
  await jobs.accept(
    { path: f.sourcePath },
    { projectId: f.projectId, kind: 'unknown' },
    randomUUID(),
  );
  await ready;
  await jobs.accept(
    { path: f.sourcePath },
    { projectId: f.projectId, kind: 'unknown' },
    randomUUID(),
  );
  jobs.cancel(f.projectId);
  release('不应落入档案的迟到文字');
  await idle(jobs, f.projectId);
  const project = f.store.get(f.projectId);
  assert.equal(project.recordings[0].status, 'cancelled');
  assert.equal(project.recordings[1].status, 'cancelled');
  assert.equal(project.notes.length, 0);
  assert(fs.existsSync(originalPath(f.directory, f.projectId, project.recordings[0])));
});

test('corrupt archives block writes; stale versions and invalid evidence cannot replace a document', (context) => {
  const f = fixture(context);
  const manual = { title: '初稿', content: '原文', summary: '人工', origin: 'manual' };
  f.store.saveDocument(f.projectId, manual, 0);
  assert.throws(() => f.store.saveDocument(f.projectId, manual, 0), /文档已更新/);
  assert.throws(
    () =>
      f.store.saveDocument(
        f.projectId,
        { ...manual, evidence: [{ noteId: randomUUID(), quote: '不存在' }] },
        1,
      ),
    /不匹配/,
  );
  fs.writeFileSync(f.store.filename, '{bad');
  const broken = new ProjectStore(f.directory);
  assert(broken.warning);
  assert.throws(() => broken.create({}), /原文件已保留/);
  assert.equal(fs.readFileSync(f.store.filename, 'utf8'), '{bad');
});

test('audio chunks cover both sides of a split and reject incomplete PCM', async (context) => {
  const f = fixture(context);
  fs.writeFileSync(f.sourcePath, wavBytes(Buffer.alloc(16000 * 2 * 141)));
  const chunks = await prepareRecording(f.directory, f.sourcePath, new AbortController().signal);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].start, 0);
  assert.equal(chunks[0].end, chunks[1].start);
  assert.equal(chunks.at(-1).end, 141);
  assert.throws(() => pcmData(wavBytes(Buffer.alloc(3))), /PCM16/);
});

test('AI prose never becomes its own evidence and hallucinated sentence IDs are rejected', (context) => {
  const f = fixture(context);
  f.store.addNote(f.projectId, { text: '真实业务目标。', kind: 'internal' });
  f.store.saveDocument(
    f.projectId,
    { title: '旧 AI 稿', content: '虚构百分之八十。', summary: '旧稿', origin: 'ai' },
    0,
  );
  const project = f.store.get(f.projectId);
  const input = documentInput(project);
  assert.equal(input.currentDocument, null);
  assert(!JSON.stringify(input).includes('百分之八十'));
  assert.throws(
    () =>
      resolveDraft(project, input.records, {
        title: '草稿',
        content: '正文',
        summary: '更新',
        evidence: [{ ref: 'R1', sentence: 999 }],
      }),
    /未通过核对/,
  );
});

test('concurrent imports stay distinct while a repeated capture ID shares one archive operation', async (context) => {
  const f = fixture(context);
  const jobs = new ProjectJobs(f.store, () => {});
  context.after(() => jobs.close());
  const options = { projectId: f.projectId, kind: 'unknown', sourcePath: f.sourcePath };
  const [first, second] = await Promise.all([jobs.archive(options), jobs.archive(options)]);
  assert.notEqual(first, second);
  const id = randomUUID();
  const operation = jobs.archive({ ...options, id });
  assert.equal(jobs.archive({ ...options, id }), operation);
  await operation;
  assert.equal(f.store.get(f.projectId).recordings.length, 3);
});

test('manual document update reports missing service configuration without losing the original notes', async (context) => {
  const f = fixture(context);
  f.store.addNote(f.projectId, { text: '保留原文。', kind: 'internal' });
  const jobs = new ProjectJobs(f.store, () => {}, {
    configuration: () => {
      throw new Error('请配置文档服务');
    },
  });
  context.after(() => jobs.close());
  await jobs.launch(f.projectId, (signal) => jobs.update(f.projectId, signal));
  assert.match(f.store.get(f.projectId).documentError, /请配置/);
  assert.equal(f.store.get(f.projectId).notes.length, 1);
  assert.equal(f.store.get(f.projectId).documents.length, 0);
});

test('mixed-source regeneration is atomic and saves evidence types without altering older versions', async (context) => {
  const f = fixture(context);
  f.store.addNote(f.projectId, { text: '客户提出两千单。', kind: 'customer' });
  f.store.addNote(f.projectId, { text: '内部建议做试点。', kind: 'internal' });
  f.store.saveDocument(
    f.projectId,
    { title: '人工稿', content: '需保留原稿', summary: '原稿', origin: 'manual' },
    0,
  );
  const original = f.store.get(f.projectId).documents;
  let fails = true;
  const jobs = new ProjectJobs(f.store, () => {}, {
    configuration: () => ({ cloud: {} }),
    revise: (project, cloud, signal) =>
      reviseDocument(project, cloud, signal, async (messages) => {
        const input = JSON.parse(messages[1].content);
        if (fails && input.section.kind === 'internal') {
          throw new Error('internal section failed');
        }
        return {
          title: '合成',
          summary: '合成',
          content: input.records[0].sentences[0].text,
          evidence: [{ ref: input.records[0].ref, sentence: 1 }],
        };
      }),
  });
  context.after(() => jobs.close());
  await jobs.launch(f.projectId, (signal) => jobs.update(f.projectId, signal));
  assert.deepEqual(f.store.get(f.projectId).documents, original);
  fails = false;
  await jobs.launch(f.projectId, (signal) => jobs.update(f.projectId, signal));
  const reopened = new ProjectStore(f.directory).get(f.projectId);
  assert.deepEqual(reopened.documents[0], original[0]);
  assert.equal(reopened.documents.at(-1).version, 2);
  assert.deepEqual(
    reopened.documents.at(-1).evidence.map((source) => source.kind),
    ['customer', 'internal'],
  );
  const latest = reopened.documents.at(-1);
  latest.evidence[0].kind = 'internal';
  assert.throws(() => f.store.saveDocument(f.projectId, latest, 2), /来源类型不匹配/);
  assert.equal(f.store.get(f.projectId).documents.length, 2);
  const archive = f.store.read();
  archive.projects[0].documents[1].evidence[0].kind = 'internal';
  fs.writeFileSync(f.store.filename, JSON.stringify(archive));
  assert.match(new ProjectStore(f.directory).warning, /原文件已保留/);
});
