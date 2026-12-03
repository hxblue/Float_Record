'use strict';

const { app, dialog, shell } = require('electron');

const { CHANNELS } = require('../shared/contracts.js');
const { writableDirectory } = require('./file-store.cjs');
const { outboxDirectory } = require('./handoff.cjs');

class PreferenceHandlers {
  constructor({
    broadcast,
    fileClient,
    formats,
    preferences,
    savePreferences,
    send,
    session,
    sources,
    trusted,
  }) {
    this.broadcast = broadcast;
    this.fileClient = fileClient;
    this.formats = formats;
    this.preferences = preferences;
    this.savePreferences = savePreferences;
    this.send = send;
    this.session = session;
    this.sources = sources;
    this.trusted = trusted;
  }

  onPreferences = (event, value) => {
    if (
      !(this.trusted(event, 'settings') || this.trusted(event, 'float')) ||
      this.session.snapshot.phase !== 'idle' ||
      !this.sources.has(value?.source) ||
      typeof value.autoOpen !== 'boolean'
    ) {
      return false;
    }
    if (value.outputFormat !== undefined && !this.formats.has(value.outputFormat)) {
      return false;
    }
    this.session.snapshot.source = value.source;
    this.session.snapshot.autoOpen = value.autoOpen;
    if (this.formats.has(value.outputFormat)) {
      this.session.snapshot.outputFormat = value.outputFormat;
    }
    try {
      this.savePreferences();
    } catch (error) {
      console.error('Cannot save preferences:', error.message);
      return false;
    }
    this.send(this.session.floating, CHANNELS.command, {
      kind: 'preferences',
      ...this.preferences(),
    });
    this.broadcast();
    return true;
  };

  onHandoff = async (event, value) => {
    if (
      !this.fileClient(event) ||
      this.session.snapshot.phase !== 'idle' ||
      typeof value?.enabled !== 'boolean'
    ) {
      return { ok: false, error: '当前不可修改外部交接' };
    }
    try {
      if (value.enabled) {
        await outboxDirectory(this.session.snapshot.outboxPath);
      }
      if (this.session.snapshot.phase !== 'idle') {
        return { ok: false, error: '录音已开始，请结束后修改外部交接' };
      }
      const previous = this.session.snapshot.handoffEnabled;
      this.session.snapshot.handoffEnabled = value.enabled;
      try {
        this.savePreferences();
      } catch (error) {
        this.session.snapshot.handoffEnabled = previous;
        throw error;
      }
      this.send(this.session.floating, CHANNELS.command, {
        kind: 'preferences',
        ...this.preferences(),
      });
      this.broadcast();
      return { ok: true, enabled: this.session.snapshot.handoffEnabled };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  };

  onDirectory = async (event, value) => {
    if (
      !this.fileClient(event) ||
      this.session.snapshot.phase !== 'idle' ||
      !['storagePath', 'downloadPath', 'outboxPath'].includes(value?.key)
    ) {
      return { ok: false, error: '当前不可修改目录' };
    }
    try {
      let directory = value.path;
      if (value.browse === true) {
        const result = await dialog.showOpenDialog(
          event.sender === this.session.floating.webContents
            ? this.session.floating
            : this.session.settings,
          {
            title: {
              storagePath: '选择录音存储文件夹',
              downloadPath: '选择默认下载文件夹',
              outboxPath: '选择外部交接 outbox 文件夹',
            }[value.key],
            buttonLabel: {
              storagePath: '保存录音到此处',
              downloadPath: '下载到此处',
              outboxPath: '使用此交接目录',
            }[value.key],
            defaultPath: this.session.snapshot[value.key] || app.getPath('documents'),
            properties: ['openDirectory', 'createDirectory'],
          },
        );
        if (result.canceled) {
          return { ok: false, cancelled: true };
        }
        directory = result.filePaths[0];
      }
      const validated = await (value.key === 'outboxPath'
        ? outboxDirectory(directory)
        : writableDirectory(directory));
      if (this.session.snapshot.phase !== 'idle') {
        return { ok: false, error: '录音已开始，请结束后修改目录' };
      }
      const previous = this.session.snapshot[value.key];
      this.session.snapshot[value.key] = validated;
      try {
        this.savePreferences();
      } catch (error) {
        this.session.snapshot[value.key] = previous;
        throw error;
      }
      this.send(this.session.floating, CHANNELS.command, {
        kind: 'preferences',
        ...this.preferences(),
      });
      this.broadcast();
      return { ok: true, path: validated };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  };

  onOpenFolder = async (event, key) => {
    if (
      !this.fileClient(event) ||
      !['storagePath', 'downloadPath', 'outboxPath'].includes(key) ||
      !this.session.snapshot[key]
    ) {
      return { ok: false, error: '无效目录' };
    }
    try {
      const error = await shell.openPath(this.session.snapshot[key]);
      return { ok: !error, error };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  };
}

module.exports = { PreferenceHandlers };
