'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

const { PresalesPanel } = require('../desktop/presales-panel.cjs');
const { ProjectStore } = require('../desktop/presales/store.cjs');
const { createDesktopSession } = require('../desktop/session-state.cjs');

function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'float-project-delete-'));
  context.after(() => {
    assert.equal(path.dirname(directory), os.tmpdir());
    assert(path.basename(directory).startsWith('float-project-delete-'));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const store = new ProjectStore(directory);
  const create = (number) =>
    store.create({ number, name: number, company: '合成客户', owner: '测试' });
  const first = create('P1');
  const second = create('P2');
  const session = createDesktopSession();
  const frame = { url: pathToFileURL(path.resolve(__dirname, '../renderer/presales.html')).href };
  const contents = { mainFrame: frame };
  session.projects = { webContents: contents };
  const sent = [];
  const panel = new PresalesPanel({ session, transport: { send: (...args) => sent.push(args) } });
  panel.store = store;
  panel.jobs = { running: new Map(), pendingArchives: new Map() };
  return {
    directory,
    store,
    first,
    second,
    session,
    panel,
    sent,
    event: { sender: contents, senderFrame: frame },
  };
}

test('deleting a bound project atomically unbinds it and persists the remaining projects', async (context) => {
  const f = fixture(context);
  f.store.addNote(f.first, { kind: 'internal', text: '合成记录' });
  f.store.saveDocument(f.first, { title: '合成文档', content: '正文', summary: '初稿' }, 0);
  f.store.bind({ projectId: f.first, kind: 'internal' });
  const unrelated = f.store.get(f.second);
  const audio = path.join(f.directory, 'recordings', f.first, 'original.wav');
  fs.mkdirSync(path.dirname(audio), { recursive: true });
  fs.writeFileSync(audio, 'synthetic original audio');
  const result = await f.panel.handle(f.panel.remove)(f.event, { projectId: f.first });
  assert.equal(result.ok, true);
  assert.equal(f.store.read().binding, null);
  assert.deepEqual(f.store.read().projects, [unrelated]);
  assert.throws(() => f.store.get(f.first), /不可用/);
  assert.deepEqual(new ProjectStore(f.directory).read(), f.store.read());
  assert.equal(fs.readFileSync(audio, 'utf8'), 'synthetic original audio');
  assert.equal(f.sent.length, 1);
});

test('deleting an unbound project preserves another project binding and supports the empty library', (context) => {
  const f = fixture(context);
  f.store.bind({ projectId: f.second, kind: 'customer' });
  f.store.remove(f.first);
  assert.equal(f.store.read().binding.projectId, f.second);
  f.store.remove(f.second);
  assert.deepEqual(new ProjectStore(f.directory).read(), {
    version: 1,
    projects: [],
    binding: null,
  });
  assert.throws(() => f.store.remove(f.second), /不可用/);
  assert.throws(() => f.store.remove('../escape'), /编号无效/);
});

test('recording, running jobs, pending archives and queued recordings reject deletion without changes', async (context) => {
  const f = fixture(context);
  const remove = () => f.panel.handle(f.panel.remove)(f.event, { projectId: f.first });
  const before = f.store.read();
  for (const phase of ['starting', 'recording', 'paused', 'stopping']) {
    f.session.snapshot.phase = phase;
    assert.equal((await remove()).ok, false);
  }
  f.session.snapshot.phase = 'idle';
  f.panel.jobs.running.set(f.first, {});
  assert.equal((await remove()).ok, false);
  f.panel.jobs.running.clear();
  f.panel.jobs.pendingArchives.set(f.first + ':pending', Promise.resolve());
  assert.equal((await remove()).ok, false);
  f.panel.jobs.pendingArchives.clear();
  assert.deepEqual(f.store.read(), before);
  f.store.commit(f.first, (project) => project.recordings.push({ status: 'queued' }));
  assert.equal((await remove()).ok, false);
  assert.equal(f.store.read().projects.length, 2);
  assert.equal(f.sent.length, 0);
});

test('foreign frames and malformed IDs cannot delete project archives', async (context) => {
  const f = fixture(context);
  const remove = f.panel.handle(f.panel.remove);
  const before = f.store.read();
  assert.equal(
    (await remove({ ...f.event, senderFrame: { ...f.event.senderFrame } }, { projectId: f.first }))
      .code,
    'ROLE',
  );
  for (const value of [undefined, {}, { projectId: '../escape' }, { projectId: 'missing' }]) {
    assert.equal((await remove(f.event, value)).ok, false);
  }
  assert.deepEqual(f.store.read(), before);
  assert.equal(f.sent.length, 0);
});

test('a failed atomic archive replacement preserves the project, binding and original file', async (context) => {
  const f = fixture(context);
  f.store.bind({ projectId: f.first, kind: 'unknown' });
  const before = f.store.read();
  const bytes = fs.readFileSync(f.store.filename);
  const target = f.store.filename;
  f.store.filename = f.directory;
  const result = await f.panel.handle(f.panel.remove)(f.event, { projectId: f.first });
  f.store.filename = target;
  assert.equal(result.ok, false);
  assert.deepEqual(f.store.read(), before);
  assert.deepEqual(fs.readFileSync(target), bytes);
  assert.equal(f.sent.length, 0);
});
