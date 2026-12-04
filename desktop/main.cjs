'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { app, safeStorage, screen } = require('electron');

const { CHANNELS, FORMATS, PHASES, SOURCES } = require('../shared/contracts.js');
const { AttachedInput } = require('./attached-input.cjs');
const { InputPopover } = require('./input-popover.cjs');
const { createDragController } = require('./drag.cjs');
const { Dictation } = require('./dictation.cjs');
const { RecordingStore } = require('./file-store.cjs');
const { FloatingWindow } = require('./floating-window.cjs');
const geometry = require('./geometry.cjs');
const { Guidance } = require('./guidance.cjs');
const { GuidanceWindow } = require('./guidance-window.cjs');
const { PreferenceHandlers } = require('./ipc-preferences.cjs');
const { RecordingHandlers } = require('./ipc-recordings.cjs');
const { registerIPC } = require('./ipc-router.cjs');
const { WindowHandlers } = require('./ipc-window.cjs');
const { MediaPermissions } = require('./media-permissions.cjs');
const { PointerController } = require('./pointer-controller.cjs');
const { Preferences } = require('./preferences.cjs');
const { PresalesPanel } = require('./presales-panel.cjs');
const { createDesktopSession } = require('./session-state.cjs');
const { initializeServiceSettings } = require('./service-settings.cjs');
const { SettingsWindow } = require('./settings-window.cjs');
const { TaskPanel } = require('./task-panel.cjs');
const { WindowTransport } = require('./window-transport.cjs');

app.setName('Float Record');
const smokeTest = process.argv.includes('--smoke-test');
const audioSmoke = smokeTest && process.argv.includes('--audio-smoke');
const handoffSmoke = audioSmoke && process.argv.includes('--handoff-smoke');
const visualCheck = smokeTest && process.argv.includes('--visual-check');
const liveDictation = audioSmoke && process.argv.includes('--live-dictation');
// The live service is opt-in for tests and can only receive the named synthetic fixture.
if (liveDictation) {
  const fixture = process.env.FLOAT_RECORD_TEST_WAV;
  if (!fixture || !path.isAbsolute(fixture) || !require('node:fs').statSync(fixture).isFile()) {
    throw new Error('A synthetic WAV fixture is required for live dictation smoke.');
  }
  app.commandLine.appendSwitch('use-file-for-fake-audio-capture', fixture);
}
if (audioSmoke) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
}
const ownsInstance = smokeTest || app.requestSingleInstanceLock();
if (!ownsInstance) {
  app.quit();
}
const session = createDesktopSession();
const store = new RecordingStore();
const formats = new Set(FORMATS);
const phases = new Set(PHASES);
const sources = new Set(SOURCES);
const entry = path.join(__dirname, '..', 'index.html');
const entryURL = pathToFileURL(entry).href;
let smoke = null;
const finishSmoke = (code) => smoke?.finishSmoke(code);
const fileClient = (event) =>
  windowTransport.trusted(event, 'settings') || windowTransport.trusted(event, 'float');

const windowTransport = new WindowTransport({ entry, entryURL, finishSmoke, session, smokeTest });
const tasks = new TaskPanel({ session, transport: windowTransport, smokeTest });
const presales = new PresalesPanel({
  session,
  transport: windowTransport,
  smokeTest,
  services:
    smokeTest &&
    (process.argv.includes('--presales-smoke') || process.argv.includes('--guidance-smoke'))
      ? require('../tests/smoke/presales.cjs').services()
      : smokeTest && process.argv.includes('--research-smoke')
        ? require('../tests/smoke/research.cjs').services()
        : smokeTest && process.argv.includes('--sections-smoke')
          ? require('../tests/smoke/document-sections.cjs').services()
          : undefined,
});
const guidanceWindow = new GuidanceWindow({ session, transport: windowTransport, smokeTest });
guidanceWindow.projectTrusted = presales.trusted;
const guidance = new Guidance({
  session,
  transport: windowTransport,
  view: guidanceWindow,
  readCapture: () => {
    const binding = presales.captureBinding;
    return binding ? { binding, project: presales.store.get(binding.projectId) } : null;
  },
  services: smokeTest ? require('../tests/smoke/guidance.cjs').services() : undefined,
});
presales.readGuidance = () => guidance.snapshot;
const probe = smokeTest ? require('../tests/smoke/dictation.cjs').createProbe(liveDictation) : null;
const preferences = new Preferences({ formats, session, smokeTest, sources });
const popover = new InputPopover(session, windowTransport);
const input = new AttachedInput({
  session,
  transport: windowTransport,
  tasks,
  preferences,
  popover,
});
const dictation = new Dictation({
  input,
  session,
  transport: windowTransport,
  tasks,
  connect: probe?.connect,
});

const pointerController = new PointerController({ session });

const floatingWindow = new FloatingWindow({
  baseWindow: (...args) => windowTransport.baseWindow(...args),
  loadWindow: (...args) => windowTransport.loadWindow(...args),
  savePreferences: (...args) => preferences.savePreferences(...args),
  scheduleMouseTick: (...args) => pointerController.scheduleMouseTick(...args),
  send: (...args) => windowTransport.send(...args),
  session,
  smokeTest,
});

const settingsWindow = new SettingsWindow({
  baseWindow: (...args) => windowTransport.baseWindow(...args),
  broadcast: (...args) => windowTransport.broadcast(...args),
  loadWindow: (...args) => windowTransport.loadWindow(...args),
  send: (...args) => windowTransport.send(...args),
  session,
  smokeTest,
});

const windowHandlers = new WindowHandlers({
  guidance,
  presales,
  input,
  tasks,
  broadcast: (...args) => windowTransport.broadcast(...args),
  mouseTick: (...args) => pointerController.mouseTick(...args),
  openSettings: (...args) => settingsWindow.openSettings(...args),
  phases,
  resizeFloating: (...args) => floatingWindow.resizeFloating(...args),
  savePreferences: (...args) => preferences.savePreferences(...args),
  scheduleMouseTick: (...args) => pointerController.scheduleMouseTick(...args),
  send: (...args) => windowTransport.send(...args),
  session,
  setIgnoring: (...args) => pointerController.setIgnoring(...args),
  sources,
  trusted: (...args) => windowTransport.trusted(...args),
});

const preferenceHandlers = new PreferenceHandlers({
  broadcast: (...args) => windowTransport.broadcast(...args),
  fileClient,
  formats,
  preferences: (...args) => preferences.preferences(...args),
  savePreferences: (...args) => preferences.savePreferences(...args),
  send: (...args) => windowTransport.send(...args),
  session,
  sources,
  trusted: (...args) => windowTransport.trusted(...args),
});

const recordingHandlers = new RecordingHandlers({
  presales,
  fileClient,
  send: (...args) => windowTransport.send(...args),
  session,
  store,
  trusted: (...args) => windowTransport.trusted(...args),
});

session.drag = createDragController({
  readCursor: () => screen.getCursorScreenPoint(),
  readBounds: () => session.floating.getBounds(),
  move: pointerController.moveFloating,
  constrain: (bounds) =>
    geometry.constrainToDisplays(
      {
        ...bounds,
        ...geometry.windowSize(
          session.snapshot.phase,
          session.snapshot.purpose,
          session.snapshot.inputAttached,
        ),
      },
      screen.getAllDisplays().map((display) => display.bounds),
    ),
  onMoved: () => windowTransport.send(session.floating, CHANNELS.command, { kind: 'drag-moved' }),
});
const mediaPermissions = new MediaPermissions({ session, entryURL });
if (smokeTest) {
  smoke = require('../tests/smoke/index.cjs').createSmoke({
    session,
    store,
    audioSmoke,
    handoffSmoke,
    visualCheck,
    moveFloating: pointerController.moveFloating,
    resizeFloating: floatingWindow.resizeFloating,
    setIgnoring: pointerController.setIgnoring,
    openSettings: settingsWindow.openSettings,
  });
}

// A rejected second process must never initialize windows while quit is pending.
if (ownsInstance) {
  app.whenReady().then(async () => {
    try {
      await preferences.initialize();
      await initializeServiceSettings(app.getPath('userData'), safeStorage);
      presales.initialize();
      registerIPC({
        windowHandlers,
        preferenceHandlers,
        recordingHandlers,
        tasks,
        dictation,
        input,
        presales,
        guidance,
        guidanceWindow,
      });
      screen.on('display-removed', fitWindows);
      screen.on('display-metrics-changed', fitWindows);
      mediaPermissions.install();
      if (smokeTest) {
        session.smokeTimeout = setTimeout(
          () => {
            console.error('DESKTOP_SMOKE_TIMEOUT');
            finishSmoke(1);
          },
          process.argv.includes('--live-task-actions') ||
            process.argv.includes('--live-active-queue')
            ? 1450000
            : liveDictation
              ? 120000
              : process.env.FLOAT_RECORD_SMOKE_WORKSPACE
                ? 90000
                : audioSmoke
                  ? 65000
                  : 25000,
        );
      }
      await floatingWindow.createFloating();
      if (session.snapshot.inputMode !== 'off') {
        await input.configure(session.snapshot.inputMode, false);
      }
      session.floating.once('closed', dictation.reset);
      session.floating.once('closed', guidance.reset);
      session.floating.webContents.on('render-process-gone', dictation.reset);
      session.floating.webContents.on('render-process-gone', guidance.reset);
      if (smokeTest) {
        await require('../tests/smoke/run.cjs').run({
          input,
          session,
          tasks,
          probe,
          liveDictation,
          smoke,
          audioSmoke,
          presales,
          store,
          guidance,
        });
        finishSmoke(0);
      }
    } catch (error) {
      console.error('Desktop startup failed:', error.stack);
      session.quitting = true;
      app.exit(1);
    }
  });
}

function fitWindows() {
  guidanceWindow.fit();
  if (session.floating && !session.floating.isDestroyed()) {
    const bounds = session.floating.getBounds();
    session.floating.setBounds(
      geometry.constrainToDisplays(
        {
          ...bounds,
          ...geometry.windowSize(
            session.snapshot.phase,
            session.snapshot.purpose,
            session.snapshot.inputAttached,
          ),
        },
        screen.getAllDisplays().map((display) => display.bounds),
      ),
    );
  }
  if (session.settings && !session.settings.isDestroyed()) {
    const bounds = session.settings.getBounds();
    session.settings.setBounds(
      geometry.constrain(bounds, screen.getDisplayMatching(bounds).workArea),
    );
  }
  if (session.tasks && !session.tasks.isDestroyed()) {
    const bounds = session.tasks.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    session.tasks.setBounds(
      geometry.constrain(
        { ...bounds, width: Math.min(730, area.width), height: Math.min(640, area.height) },
        area,
      ),
    );
  }
  if (session.projects && !session.projects.isDestroyed()) {
    const bounds = session.projects.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    session.projects.setBounds(
      geometry.constrain(
        { ...bounds, width: Math.min(1000, area.width), height: Math.min(760, area.height) },
        area,
      ),
    );
  }
}
app.on('before-quit', (event) => {
  if (!smokeTest && session.snapshot.phase !== 'idle') {
    event.preventDefault();
    session.floating?.close();
  } else {
    session.quitting = true;
  }
});
app.on('will-quit', () => {
  guidance.reset();
  input.close();
  presales.jobs?.close();
});
app.on('window-all-closed', () => app.quit());
app.on('second-instance', () => {
  if (session.floating && !session.floating.isDestroyed()) {
    session.floating.showInactive();
    session.floating.moveTop();
  }
});
