'use strict';

const { screen } = require('electron');

const { CHANNELS } = require('../shared/contracts.js');
const geometry = require('./geometry.cjs');

class SettingsWindow {
  constructor({ baseWindow, broadcast, loadWindow, send, session, smokeTest }) {
    this.baseWindow = baseWindow;
    this.broadcast = broadcast;
    this.loadWindow = loadWindow;
    this.send = send;
    this.session = session;
    this.smokeTest = smokeTest;
  }

  openSettings = async (tab = 'settings') => {
    if (this.session.snapshot.phase !== 'idle' || !this.session.floating) {
      return false;
    }
    if (!this.session.settings || this.session.settings.isDestroyed()) {
      const bounds = this.session.floating.getBounds();
      this.session.settings = this.baseWindow(
        'settings',
        geometry.settingsBounds(bounds, screen.getDisplayMatching(bounds).workArea),
      );
      this.session.settings.on('close', (event) => {
        if (!this.session.quitting && this.session.floating) {
          event.preventDefault();
          this.session.settings.hide();
          this.send(this.session.settings, CHANNELS.command, { kind: 'reset-player' });
        }
      });
      this.session.settingsLoading = this.loadWindow(this.session.settings, 'settings');
    }
    if (this.session.settingsLoading) {
      await this.session.settingsLoading;
    }
    if (this.session.snapshot.phase !== 'idle') {
      return false;
    }
    this.broadcast();
    this.send(this.session.settings, CHANNELS.command, {
      kind: 'tab',
      tab: tab === 'files' ? 'files' : 'settings',
    });
    if (!this.smokeTest) {
      this.session.settings.show();
    }
    return true;
  };
}

module.exports = { SettingsWindow };
