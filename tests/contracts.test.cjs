'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const { WindowHandlers } = require('../desktop/ipc-window.cjs');
const { createDesktopSession } = require('../desktop/session-state.cjs');
const {
  CHANNELS,
  PHASES,
  TRANSITIONS,
  canTransition,
  transition,
} = require('../shared/contracts.js');

function preloadHost(channels = CHANNELS, extra = []) {
  const calls = [];
  let exposed;
  const events = new Map();
  const sandbox = {
    require: (name) => {
      assert.equal(name, 'electron');
      return {
        contextBridge: {
          exposeInMainWorld: (name, api) => {
            assert.equal(name, 'floatDesktop');
            exposed = api;
          },
        },
        ipcRenderer: {
          invoke: (...args) => {
            calls.push(args);
            return Promise.resolve();
          },
          send: (...args) => {
            calls.push(args);
          },
          on: (key, fn) => {
            events.set(key, fn);
          },
          removeListener: (key, fn) => {
            assert.equal(events.get(key), fn);
            events.delete(key);
          },
        },
      };
    },
    process: {
      argv: [
        ...extra,
        '--float-role=settings',
        '--float-channels=' + encodeURIComponent(JSON.stringify(channels)),
      ],
    },
    window: { addEventListener: () => {} },
    document: { documentElement: { dataset: {} } },
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../desktop/preload.cjs'), 'utf8'),
    sandbox,
  );
  return { api: exposed, calls, events };
}

test('recording transitions follow the full shared matrix and reject invalid transitions without mutation', () => {
  for (const previous of PHASES) {
    for (const next of PHASES) {
      const allowed = previous === next || TRANSITIONS[previous].includes(next);
      assert.equal(canTransition(previous, next), allowed);
      const state = { phase: previous };
      if (allowed) {
        transition(state, next);
        assert.equal(state.phase, next);
      } else {
        assert.throws(() => transition(state, next), /INVALID_RECORDING_TRANSITION/);
        assert.equal(state.phase, previous);
      }
    }
  }
  assert.equal(canTransition('unknown', 'idle'), false);
  assert.equal(canTransition('idle', 'unknown'), false);
});

test('main rejects invalid state transitions and unauthorized senders before changing the snapshot', () => {
  const session = createDesktopSession();
  const broadcast = [];
  const handlers = new WindowHandlers({
    session,
    phases: new Set(PHASES),
    sources: new Set(['mic', 'system', 'all']),
    trusted: (event) => event.trusted === true,
    broadcast: () => broadcast.push(1),
    resizeFloating: () => {},
    send: () => {},
  });
  handlers.onState({ trusted: false }, { phase: 'starting' });
  assert.equal(session.snapshot.phase, 'idle');
  const previous = console.error;
  const diagnostics = [];
  console.error = (...args) => diagnostics.push(args);
  try {
    handlers.onState({ trusted: true }, { phase: 'paused' });
  } finally {
    console.error = previous;
  }
  assert.equal(session.snapshot.phase, 'idle');
  assert.equal(broadcast.length, 0);
  assert.equal(diagnostics[0][0], 'INVALID_RECORDING_TRANSITION:');
  handlers.onState({ trusted: true }, { phase: 'starting' });
  handlers.onState({ trusted: true }, { phase: 'recording' });
  assert.equal(session.snapshot.phase, 'recording');
  assert.equal(broadcast.length, 2);
});

test('sandbox preload uses the injected channel table, exposes narrow methods and disposes subscriptions', async () => {
  const host = preloadHost(CHANNELS, ['--float-channels=' + encodeURIComponent('{}')]);
  const pairs = {
    openServiceSettings: 'openServiceSettings',
    readServiceSettings: 'readServiceSettings',
    saveServiceSettings: 'saveServiceSettings',
    startCompanyResearch: 'startCompanyResearch',
    researchProject: 'researchProject',
    openResearchSource: 'openResearchSource',
    researchDraft: 'researchDraft',
    startGuidance: 'startGuidance',
    guidanceAudio: 'guidanceAudio',
    endGuidance: 'endGuidance',
    guidanceState: 'guidanceState',
    ready: 'ready',
    publish: 'state',
    frame: 'frame',
    drag: 'drag',
    openSettings: 'openSettings',
    openTasks: 'openTasks',
    startDictation: 'startDictation',
    dictationAudio: 'dictationAudio',
    endDictation: 'endDictation',
    saveDictation: 'saveDictation',
    hideTasks: 'hideTasks',
    taskLibrary: 'taskLibrary',
    taskWorkspace: 'taskWorkspace',
    taskThreads: 'taskThreads',
    focusTask: 'focusTask',
    organizeTask: 'organizeTask',
    publishTask: 'publishTask',
    saveTask: 'saveTask',
    deleteTask: 'deleteTask',
    deleteProject: 'deleteProject',
    hideSettings: 'hideSettings',
    close: 'close',
    savePreferences: 'preferences',
    configureHandoff: 'handoff',
    directory: 'directory',
    openFolder: 'openFolder',
    storeRecording: 'storeRecording',
    downloadRecords: 'downloadRecords',
    fileAction: 'fileAction',
  };
  for (const [method, key] of Object.entries(pairs)) {
    await host.api[method]({ value: method });
    assert.equal(host.calls.at(-1)[0], CHANNELS[key]);
  }
  assert.equal(host.api.role, 'settings');
  assert.equal(host.api.send, undefined);
  assert.equal(host.api.invoke, undefined);
  let delivered;
  const unsubscribe = host.api.onSnapshot((value) => {
    delivered = value;
  });
  host.events.get(CHANNELS.snapshot)({}, 'snapshot');
  assert.equal(delivered, 'snapshot');
  unsubscribe();
  assert.equal(host.events.size, 0);
});

test('malformed or incomplete preload contracts fail before exposing capabilities', () => {
  assert.throws(() => preloadHost({}), /Incomplete trusted desktop channel contract/);
  assert.throws(
    () => preloadHost({ ...CHANNELS, ready: 'other:channel' }),
    /Invalid trusted desktop channel contract/,
  );
});
