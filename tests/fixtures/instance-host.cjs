'use strict';
// Test-only host: exercise the real main entry and lock with isolated profile,
// but suppress every visible-window method. No recording action is injected.
const path = require('node:path');

const { BrowserWindow, app } = require('electron');

const profile = process.env.FLOAT_RECORD_TEST_PROFILE;

if (
  !profile ||
  !path.isAbsolute(profile) ||
  !path.basename(path.dirname(profile)).startsWith('float-instance-test-')
) {
  throw new Error('Missing isolated test profile');
}
app.setPath('userData', profile);
BrowserWindow.prototype.show = function () {};
BrowserWindow.prototype.showInactive = function () {};
app.on('browser-window-created', (_event, win) => {
  console.log('INSTANCE_WINDOW_CREATED');
  win.webContents.once('did-finish-load', () =>
    setTimeout(() => console.log('INSTANCE_READY'), 300),
  );
});
app.on('second-instance', () => {
  console.log('INSTANCE_SECOND_RECEIVED');
  setTimeout(() => app.quit(), 200);
});
setTimeout(() => {
  console.error('INSTANCE_TEST_TIMEOUT');
  app.exit(1);
}, 15000).unref();
require('../../desktop/main.cjs');
