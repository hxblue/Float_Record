'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

const { RecordingHandlers } = require('../desktop/ipc-recordings.cjs');
const { PresalesPanel } = require('../desktop/presales-panel.cjs');
const { createDesktopSession } = require('../desktop/session-state.cjs');
const { WindowHandlers } = require('../desktop/ipc-window.cjs');
const { PHASES, SOURCES } = require('../shared/contracts.js');

test('only the exact project main frame can read archives; reads do not trigger refresh loops', async () => {
  const session = createDesktopSession();
  const frame = { url: pathToFileURL(path.resolve(__dirname, '../renderer/presales.html')).href };
  const contents = { mainFrame: frame };
  session.projects = { webContents: contents };
  const sent = [];
  const panel = new PresalesPanel({ session, transport: { send: (...args) => sent.push(args) } });
  panel.store = { read: () => ({ projects: [], binding: null }), warning: '' };
  panel.jobs = {
    services: { configuration: () => ({ asrKey: 'not-exposed', cloud: { key: 'secret' } }) },
    running: new Map(),
  };
  const read = panel.handle(panel.library);
  const trusted = { sender: contents, senderFrame: frame };
  const result = await read(trusted);
  assert.equal(result.ok, true);
  assert.equal(result.configured, true);
  assert(!JSON.stringify(result).includes('secret'));
  assert.equal(sent.length, 0);
  assert.equal((await read({ ...trusted, senderFrame: { ...frame } })).ok, false);
  frame.url += '?spoof=true';
  assert.equal((await read(trusted)).ok, false);
});

test('recording binding freezes at start, ignores selection changes and excludes task dictation', () => {
  const session = createDesktopSession();
  const panel = new PresalesPanel({ session, transport: { send: () => {} } });
  let binding = { projectId: randomUUID(), kind: 'internal' };
  const first = binding.projectId;
  panel.store = { read: () => ({ binding: structuredClone(binding) }) };
  const handlers = new WindowHandlers({
    session,
    presales: panel,
    tasks: { beginSpeech: () => {}, endSpeech: () => {} },
    phases: new Set(PHASES),
    sources: new Set(SOURCES),
    trusted: () => true,
    broadcast: () => {},
    resizeFloating: () => {},
  });
  handlers.onState({}, { phase: 'starting' });
  binding = { projectId: randomUUID(), kind: 'customer' };
  handlers.onState({}, { phase: 'recording' });
  assert.equal(panel.captureBinding.projectId, first);
  assert.throws(() => panel.select(null), /先结束/);
  handlers.onState({}, { phase: 'idle' });
  assert.equal(panel.captureBinding, null);
  handlers.onState({}, { phase: 'starting', purpose: 'dictation', dictationId: randomUUID() });
  assert.equal(panel.captureBinding, null);
});

test('a failed original save cannot enqueue a project job', async () => {
  let accepted = 0;
  const handlers = new RecordingHandlers({
    session: { snapshot: { phase: 'stopping' } },
    trusted: () => true,
    store: {
      save: async () => {
        throw new Error('synthetic disk failure');
      },
    },
    presales: {
      captureBinding: { projectId: randomUUID(), kind: 'unknown' },
      jobs: {
        accept: () => {
          accepted++;
        },
      },
    },
  });
  assert.equal((await handlers.onStoreRecording({}, { id: randomUUID() })).ok, false);
  assert.equal(accepted, 0);
});
