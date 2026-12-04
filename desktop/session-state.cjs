'use strict';

// Main-process session only. Window lifecycle owns handles/timers; IPC handlers
// own snapshot updates. No renderer or external consumer can access this object.
function createDesktopSession() {
  return {
    floating: null,
    hubOffset: 0,
    edgeShift: 0,
    settings: null,
    tasks: null,
    projects: null,
    guidance: null,
    poll: null,
    smokeTimeout: null,
    ignoring: true,
    shrink: null,
    quitting: false,
    frame: { upper: false, lower: false },
    snapshot: {
      phase: 'idle',
      inputMode: 'off',
      inputEnding: 'direct',
      inputError: '',
      source: 'mic',
      autoOpen: true,
      outputFormat: 'webm',
      storagePath: '',
      downloadPath: '',
      handoffEnabled: false,
      outboxPath: '',
      records: [],
    },
    smokeFiles: null,
    configFile: null,
    savedPreferences: false,
    savedPosition: null,
    positionSave: null,
    settingsLoading: null,
    ready: new Set(),
    pendingReady: new Map(),
    drag: null,
    visualDirectory: null,
  };
}
module.exports = { createDesktopSession };
