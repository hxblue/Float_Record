'use strict';

const path = require('node:path');

const { BrowserWindow } = require('electron');

const { CHANNELS } = require('../shared/contracts.js');

class WindowTransport {
  constructor({ entry, entryURL, finishSmoke, session, smokeTest }) {
    this.entry = entry;
    this.entryURL = entryURL;
    this.finishSmoke = finishSmoke;
    this.session = session;
    this.smokeTest = smokeTest;
  }

  trusted = (event, role) => {
    const target = role === 'float' ? this.session.floating : this.session.settings;
    return (
      !!target &&
      event.sender === target.webContents &&
      event.senderFrame === event.sender.mainFrame &&
      event.senderFrame.url.split('?')[0] === this.entryURL
    );
  };

  send = (target, channel, value) => {
    if (target && !target.isDestroyed()) {
      target.webContents.send(channel, value);
    }
  };

  broadcast = () => {
    this.send(this.session.settings, CHANNELS.snapshot, this.session.snapshot);
  };

  baseWindow = (role, bounds) => {
    const win = new BrowserWindow({
      ...bounds,
      title: {
        float: 'HJ · Float Record',
        settings: 'HJ · 录音设置',
        tasks: 'Float Record · 任务面板',
        input: 'Float Record · 输入口述',
        projects: 'Float Record · 售前项目',
        guidance: 'Float Record · 沟通提示',
      }[role],
      frame: false,
      thickFrame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      minWidth: 1,
      minHeight: 1,
      hasShadow: role !== 'float',
      ...(['input', 'guidance'].includes(role) ? { focusable: false } : {}),
      skipTaskbar: ['float', 'input', 'guidance'].includes(role),
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false,
        additionalArguments: [
          `--float-role=${role}`,
          '--float-channels=' + encodeURIComponent(JSON.stringify(CHANNELS)),
        ],
      },
    });
    win.setMenuBarVisibility(false);
    if (this.smokeTest) {
      win.webContents.on('console-message', (details) => {
        if (
          details.level === 'error' ||
          details.level === 'warning' ||
          Number(details.level) >= 2
        ) {
          console.error('RENDERER_CHECK:', details.message);
        }
      });
    }
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.on('will-attach-webview', (event) => event.preventDefault());
    win.webContents.on('render-process-gone', (_event, detail) => {
      console.error(`Desktop ${role} renderer exited:`, detail.reason);
      if (this.smokeTest) {
        this.finishSmoke(1);
      }
    });
    win.on('blur', () => {
      if (role === 'float') {
        this.session.drag.cancel();
        this.send(this.session.floating, CHANNELS.command, { kind: 'drag-cancel' });
      }
    });
    return win;
  };

  loadWindow = async (win, role) => {
    const rendererReady = new Promise((resolve) => {
      this.session.pendingReady.set(win.webContents.id, resolve);
    });
    await win.loadFile(this.entry, { query: { window: role } });
    await rendererReady;
  };
}

module.exports = { WindowTransport };
