'use strict';

// Composition root only. Each controller owns its effects and receives explicit ports.
const $ = (id) => document.getElementById(id);
const desktop = window.floatDesktop || null;
const audioCodec = window.FloatAudio;
const labels = window.FloatContracts.SOURCE_LABELS;
const connection = { ready: false };
const interaction = { drag: null, suppressLogoClick: false };
const selectedRecords = new Set();
const state = {
  phase: 'idle',
  purpose: 'recording',
  source: 'mic',
  autoOpen: true,
  closed: false,
  outputFormat: 'webm',
  recordingFormat: 'webm',
  storagePath: '',
  downloadPath: '',
  handoffEnabled: false,
  outboxPath: '',
  recorder: null,
  streams: [],
  context: null,
  analyser: null,
  chunks: [],
  records: [],
  elapsed: 0,
  startedAt: 0,
  timer: null,
  animation: null,
  request: 0,
  clickTimer: null,
  recordingSource: 'mic',
  recordingStarted: null,
  previousFocus: null,
};

const statusView = new window.FloatRecord.StatusView({
  $,
  closeSettings: (...args) => settingsView.closeSettings(...args),
  connection,
  desktop,
  state,
});

const waveformView = new window.FloatRecord.WaveformView({
  $,
  formatTime: (...args) => statusView.formatTime(...args),
  state,
});

const captureController = new window.FloatRecord.CaptureController({
  guidance: new window.FloatRecord.GuidanceController({
    desktop,
    state,
    notify: (...args) => statusView.notify(...args),
  }),
  dictation: new window.FloatRecord.Dictation({ $, desktop, state }),
  $,
  animateWaveform: (...args) => waveformView.animateWaveform(...args),
  audioCodec,
  bars: waveformView.bars,
  finishRecording: (...args) => completionController.finishRecording(...args),
  freezeTimer: (...args) => waveformView.freezeTimer(...args),
  labels,
  notify: (...args) => statusView.notify(...args),
  setPhase: (...args) => statusView.setPhase(...args),
  startTimer: (...args) => waveformView.startTimer(...args),
  state,
});

const completionController = new window.FloatRecord.CompletionController({
  completeDictation: () => captureController.completeDictation(),
  $,
  audioCodec,
  cleanupCapture: (...args) => captureController.cleanupCapture(...args),
  desktop,
  formatTime: (...args) => statusView.formatTime(...args),
  freezeTimer: (...args) => waveformView.freezeTimer(...args),
  labels,
  notify: (...args) => statusView.notify(...args),
  openSettings: (...args) => settingsView.openSettings(...args),
  renderFiles: (...args) => filesController.renderFiles(...args),
  setPhase: (...args) => statusView.setPhase(...args),
  state,
});

const preferencesController = new window.FloatRecord.PreferencesController({
  $,
  audioCodec,
  desktop,
  labels,
  notify: (...args) => statusView.notify(...args),
  state,
});

const settingsView = new window.FloatRecord.SettingsView({
  $,
  desktop,
  notify: (...args) => statusView.notify(...args),
  state,
});

const filesController = new window.FloatRecord.FilesController({
  $,
  desktop,
  notify: (...args) => statusView.notify(...args),
  publishDesktopState: (...args) => statusView.publishDesktopState(...args),
  resetPlayer: (...args) => settingsView.resetPlayer(...args),
  selectedRecords,
  state,
});

const controls = new window.FloatRecord.Controls({
  $,
  notify: statusView.notify,
  closeSettings: (...args) => settingsView.closeSettings(...args),
  desktop,
  frameInteractions: statusView.frameInteractions,
  interaction,
  openSettings: (...args) => settingsView.openSettings(...args),
  resetPlayer: (...args) => settingsView.resetPlayer(...args),
  startRecording: (...args) => captureController.startRecording(...args),
  state,
  stopRecording: (...args) => captureController.stopRecording(...args),
  toggleRecording: (...args) => captureController.toggleRecording(...args),
  updateFrameExtensions: (...args) => statusView.updateFrameExtensions(...args),
});

const dragController = new window.FloatRecord.DragController({
  $,
  desktop,
  interaction,
  positionSettings: (...args) => settingsView.positionSettings(...args),
  state,
});

const desktopBridge = new window.FloatRecord.DesktopBridge({
  capture: captureController,
  $,
  applyDesktopPreferences: (...args) => preferencesController.applyDesktopPreferences(...args),
  connection,
  desktop,
  downloadRecords: (...args) => filesController.downloadRecords(...args),
  endDrag: (...args) => dragController.endDrag(...args),
  interaction,
  notify: (...args) => statusView.notify(...args),
  publishDesktopState: (...args) => statusView.publishDesktopState(...args),
  removeRecords: (...args) => filesController.removeRecords(...args),
  renderFiles: (...args) => filesController.renderFiles(...args),
  resetPlayer: (...args) => settingsView.resetPlayer(...args),
  saveSettings: (...args) => preferencesController.saveSettings(...args),
  selectSettingsTab: (...args) => settingsView.selectSettingsTab(...args),
  state,
  updateFrameExtensions: (...args) => statusView.updateFrameExtensions(...args),
});

preferencesController.install();
settingsView.install();
filesController.install();
controls.install();
dragController.install();
desktopBridge.install();

window.addEventListener('beforeunload', () => {
  ++state.request;
  clearTimeout(state.clickTimer);
  clearInterval(state.timer);
  captureController.cleanupCapture();
  state.records.forEach((record) => URL.revokeObjectURL(record.url));
});
for (const [format, label] of [
  ['ogg', 'Ogg / Opus'],
  ['m4a', 'M4A / AAC'],
]) {
  if (!audioCodec.mimeFor(format, MediaRecorder)) {
    continue;
  }
  const option = document.createElement('option');
  option.value = format;
  option.textContent = label;
  $('outputFormat').append(option);
}
if (!desktop) {
  document
    .querySelectorAll(
      '[data-browse], [data-open-folder], #storagePath, #downloadPath, #outboxPath, #handoffEnabled',
    )
    .forEach((element) => {
      element.disabled = true;
    });
  $('directoryHint').textContent =
    '目录选择、校验及打开文件夹请使用桌面版；预览下载位置由浏览器设置决定。';
}
preferencesController.loadSettings();
statusView.setPhase('idle');
filesController.renderFiles();
