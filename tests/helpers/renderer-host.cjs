'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { parseHTML } = require('linkedom');

const { FakeClock } = require('./fake-clock.cjs');
const { createMedia } = require('./fake-media.cjs');

const root = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const code = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');

function configureDocument(document, $) {
  Object.defineProperty(document, 'activeElement', { writable: true, value: document.body });
  document.querySelectorAll('button, [tabindex]').forEach((element) => {
    element.focus = () => {
      document.activeElement = element;
    };
  });
  let selectedFormat = 'webm';
  Object.defineProperty($('outputFormat'), 'value', {
    get: () => selectedFormat,
    set: (value) => {
      selectedFormat = value;
    },
    configurable: true,
  });
  document.querySelectorAll('*').forEach((element) => {
    element.setPointerCapture = () => {};
  });
  $('floatModule').getBoundingClientRect = () => {
    const left = parseFloat($('floatModule').style.left || '32');
    const top = parseFloat($('floatModule').style.top || '32');
    return { left, top, width: 132, height: 145.2, right: left + 132, bottom: top + 145.2 };
  };
  Object.defineProperty($('settingsPanel'), 'offsetHeight', { get: () => 540 });
  $('audioPlayer').pause = () => {};
  $('audioPlayer').load = () => {};
  $('audioPlayer').play = async () => {};
}

function createStorage(options) {
  const storage = new Map(Object.entries(options.storage || {}));
  return {
    storage,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        if (options.blockStorage) {
          throw new Error('Storage blocked');
        }
        storage.set(key, value);
      },
    },
  };
}
function createSandbox({ document, dom, options, media, clock, localStorage, revoked }) {
  let objectId = 0;
  return {
    document,
    window: {
      MediaRecorder: media.Recorder,
      addEventListener: (...args) => dom.addEventListener(...args),
      ...(options.desktop ? { floatDesktop: options.desktop } : {}),
    },
    console,
    Blob,
    DOMException,
    MediaStream: media.Stream,
    AudioContext: media.Context,
    MediaRecorder: media.Recorder,
    localStorage,
    innerWidth: 1200,
    innerHeight: 800,
    navigator: media.navigator,
    crypto: { randomUUID: () => `test-${++objectId}` },
    URL: {
      createObjectURL: () => `blob:test-${++objectId}`,
      revokeObjectURL: (url) => revoked.push(url),
    },
    performance: { now: () => clock.now },
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
  };
}
function evaluateRenderer(document, sandbox) {
  vm.createContext(sandbox);
  for (const script of document.querySelectorAll('script[src]')) {
    const file = script.getAttribute('src');
    if (file !== 'app.js') {
      vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), sandbox);
    }
  }
  vm.runInContext(
    code +
      '\nglobalThis.testApi = { state, startRecording: captureController.startRecording, stopRecording: captureController.stopRecording, toggleRecording: captureController.toggleRecording, openSettings: settingsView.openSettings, setSource: preferencesController.setSource, saveSettings: preferencesController.saveSettings };',
    sandbox,
  );
}

// Deterministic clocks, synthetic streams and temp-free DOM: never requests a device.
function setup(options = {}) {
  const { document, window: dom } = parseHTML(html);
  const $ = (id) => document.getElementById(id);
  const media = createMedia(options);
  const clock = new FakeClock();
  const { storage, localStorage } = createStorage(options);
  const revoked = [];
  const sandbox = createSandbox({ document, dom, options, media, clock, localStorage, revoked });
  configureDocument(document, $);
  evaluateRenderer(document, sandbox);
  function fire(id, type, fields = {}) {
    const event = new dom.Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, fields);
    $(id).dispatchEvent(event);
  }
  return {
    $,
    fire,
    advance: clock.advance,
    flush: clock.flush,
    frame: clock.frame,
    actions: media.actions,
    tracks: media.tracks,
    contexts: media.contexts,
    revoked,
    sandbox,
    storage,
    api: sandbox.testApi,
    get recorder() {
      return media.recorder;
    },
  };
}

function desktopBridge(role = 'float') {
  const calls = [];
  let onCommand, onSnapshot;
  const snapshot = { phase: 'idle', source: 'mic', autoOpen: false, records: [] };
  return {
    role,
    calls,
    ready: async () => ({ snapshot, hasPreferences: true }),
    publish: (value) => calls.push(['publish', value]),
    frame: (value) => calls.push(['frame', value]),
    drag: (active) => calls.push(['drag', active]),
    openSettings: async (tab) => {
      calls.push(['open-settings', tab]);
      return true;
    },
    openTasks: async (tab) => {
      calls.push(['open-tasks', tab]);
      return { ok: true };
    },
    openProjects: async () => {
      calls.push(['open-projects']);
      return { ok: true };
    },
    hideSettings: () => calls.push(['hide-settings']),
    close: () => calls.push(['close']),
    savePreferences: async (value) => {
      calls.push(['preferences', value]);
      return true;
    },
    fileAction: (value) => calls.push(['file-action', value]),
    storeRecording: async (value) => {
      calls.push(['store-recording', value]);
      return { ok: true };
    },
    configureHandoff: async (value) => {
      calls.push(['configure-handoff', value]);
      return { ok: true, enabled: value.enabled };
    },
    downloadRecords: async (value) => {
      calls.push(['download-records', value]);
      return { ok: true, count: value.ids.length };
    },
    directory: async (value) => {
      calls.push(['directory', value]);
      return { ok: true, path: value.path || 'D:\\recordings' };
    },
    openFolder: async (key) => {
      calls.push(['open-folder', key]);
      return { ok: true };
    },
    onCommand: (callback) => {
      onCommand = callback;
    },
    onSnapshot: (callback) => {
      onSnapshot = callback;
    },
    command: (value) => onCommand(value),
    snapshot: (value) => onSnapshot(value),
  };
}
module.exports = { setup, desktopBridge, root, html, css };
