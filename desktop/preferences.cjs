'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { app } = require('electron');

const { outboxDirectory } = require('./handoff.cjs');

class Preferences {
  constructor({ formats, session, smokeTest, sources }) {
    this.formats = formats;
    this.session = session;
    this.smokeTest = smokeTest;
    this.sources = sources;
  }

  preferences = () => {
    return {
      source: this.session.snapshot.source,
      inputMode: this.session.snapshot.inputMode,
      inputEnding: this.session.snapshot.inputEnding,
      autoOpen: this.session.snapshot.autoOpen,
      outputFormat: this.session.snapshot.outputFormat,
      storagePath: this.session.snapshot.storagePath,
      downloadPath: this.session.snapshot.downloadPath,
      handoffEnabled: this.session.snapshot.handoffEnabled,
      outboxPath: this.session.snapshot.outboxPath,
    };
  };

  savePreferences = () => {
    if (this.smokeTest) {
      this.session.savedPreferences = true;
      return;
    }
    fs.mkdirSync(path.dirname(this.session.configFile), { recursive: true });
    const temporary = this.session.configFile + '.tmp';
    const bounds =
      this.session.floating && !this.session.floating.isDestroyed()
        ? this.session.floating.getBounds()
        : this.session.savedPosition;
    const position = bounds
      ? { x: bounds.x + this.session.hubOffset - this.session.edgeShift, y: bounds.y }
      : null;
    fs.writeFileSync(temporary, JSON.stringify({ ...this.preferences(), position }, null, 2));
    fs.renameSync(temporary, this.session.configFile);
    this.session.savedPreferences = true;
  };

  initialize = async () => {
    this.session.configFile = path.join(app.getPath('userData'), 'preferences.json');
    if (this.smokeTest) {
      this.session.smokeFiles = fs.mkdtempSync(
        path.join(app.getPath('temp'), 'float-record-smoke-'),
      );
    }
    const defaults = {
      storagePath: path.join(this.session.smokeFiles || app.getPath('userData'), 'recordings'),
      downloadPath: this.session.smokeFiles
        ? path.join(this.session.smokeFiles, 'downloads')
        : app.getPath('downloads'),
    };
    for (const directory of Object.values(defaults)) {
      fs.mkdirSync(directory, { recursive: true });
    }
    Object.assign(this.session.snapshot, defaults);
    console.log(`DESKTOP_DATA_DIR: ${app.getPath('userData')}`);
    try {
      const value = JSON.parse(fs.readFileSync(this.session.configFile, 'utf8'));
      if (this.sources.has(value.source) && typeof value.autoOpen === 'boolean') {
        Object.assign(this.session.snapshot, { source: value.source, autoOpen: value.autoOpen });
        this.session.savedPreferences = true;
      }
      if (this.formats.has(value.outputFormat)) {
        this.session.snapshot.outputFormat = value.outputFormat;
      }
      if (!this.smokeTest) {
        this.session.snapshot.inputEnding = value.inputEnding === 'review' ? 'review' : 'direct';
        this.session.snapshot.inputMode = ['x1', 'x2', 'keyboard'].includes(value.inputMode)
          ? value.inputMode
          : 'off';
        this.session.snapshot.handoffEnabled = value.handoffEnabled === true;
        if (typeof value.outboxPath === 'string') {
          this.session.snapshot.outboxPath = value.outboxPath;
        }
      }
      for (const key of ['storagePath', 'downloadPath']) {
        if (!this.smokeTest && typeof value[key] === 'string' && path.isAbsolute(value[key])) {
          this.session.snapshot[key] = value[key];
        }
      }
      if (Number.isInteger(value.position?.x) && Number.isInteger(value.position?.y)) {
        this.session.savedPosition = value.position;
      }
    } catch (error) {
      // A missing file is normal on first launch. Corrupt or unreadable config
      // uses the same defaults, but must remain diagnosable.
      if (error.code !== 'ENOENT') {
        console.error('PREFERENCES_LOAD_FAILED:', error.message);
      }
    }
    if (this.session.snapshot.handoffEnabled) {
      try {
        await outboxDirectory(this.session.snapshot.outboxPath);
      } catch (error) {
        console.error(`HANDOFF_CONFIG_INVALID: ${error.message}`);
      }
    }
  };
}

module.exports = { Preferences };
