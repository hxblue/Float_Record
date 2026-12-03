'use strict';

// Dependencies are injected by app.js; methods stay bound for DOM/media callbacks.
window.FloatRecord.DesktopBridge = class DesktopBridge {
  constructor({
    $,
    applyDesktopPreferences,
    connection,
    capture,
    desktop,
    downloadRecords,
    endDrag,
    interaction,
    notify,
    publishDesktopState,
    removeRecords,
    renderFiles,
    resetPlayer,
    saveSettings,
    selectSettingsTab,
    state,
    updateFrameExtensions,
  }) {
    this.$ = $;
    this.applyDesktopPreferences = applyDesktopPreferences;
    this.connection = connection;
    this.capture = capture;
    this.desktop = desktop;
    this.downloadRecords = downloadRecords;
    this.endDrag = endDrag;
    this.interaction = interaction;
    this.notify = notify;
    this.publishDesktopState = publishDesktopState;
    this.removeRecords = removeRecords;
    this.renderFiles = renderFiles;
    this.resetPlayer = resetPlayer;
    this.saveSettings = saveSettings;
    this.selectSettingsTab = selectSettingsTab;
    this.state = state;
    this.updateFrameExtensions = updateFrameExtensions;
  }

  subscribeSnapshot = () => {
    this.desktop.onSnapshot((value) => {
      if (this.desktop.role !== 'settings') {
        return;
      }
      this.state.phase = 'idle';
      this.applyDesktopPreferences(value);
      this.state.phase = value.phase;
      this.$('outputFormat').disabled = value.phase !== 'idle';
      this.$('handoffEnabled').disabled = value.phase !== 'idle';
      this.state.records = value.records.map((record) => ({
        ...record,
        blob: { size: record.size },
      }));
      this.renderFiles();
    });
  };

  subscribeCommands = () => {
    this.desktop.onCommand((command) => {
      if (command.kind === 'drag-moved' && this.desktop.role === 'float' && this.interaction.drag) {
        this.interaction.suppressLogoClick = true;
        clearTimeout(this.state.clickTimer);
      }
      if (command.kind === 'input-start' && this.desktop.role === 'float') {
        this.capture.startRecording('dictation', command.id);
      }
      if (command.kind === 'input-stop' && command.id === this.state.inputId) {
        this.capture.stopRecording();
      }
      if (command.kind === 'drag-cancel') {
        this.endDrag();
      }
      if (command.kind === 'notify') {
        this.notify(command.message);
      }
      if (command.kind === 'preferences' && this.desktop.role === 'float') {
        this.applyDesktopPreferences(command);
        this.publishDesktopState();
      }
      if (command.kind === 'tab' && this.desktop.role === 'settings') {
        this.selectSettingsTab(command.tab);
      }
      if (command.kind === 'reset-player' && this.desktop.role === 'settings') {
        this.resetPlayer();
      }
      if (command.kind === 'file-action' && this.desktop.role === 'float') {
        const ids =
          command.ids ||
          (command.action === 'clear'
            ? this.state.records.map((record) => record.id)
            : [command.id]);
        if (command.action === 'download') {
          this.downloadRecords(ids);
        } else {
          this.removeRecords(ids);
        }
      }
    });
  };

  handshake = () => {
    this.desktop
      .ready()
      .then(({ snapshot, hasPreferences }) => {
        if (hasPreferences || this.desktop.role === 'settings') {
          this.applyDesktopPreferences(snapshot);
        }
        this.connection.ready = true;
        if (this.desktop.role === 'settings') {
          this.state.records = snapshot.records.map((record) => ({
            ...record,
            blob: { size: record.size },
          }));
          this.$('settingsPanel').hidden = false;
          this.renderFiles();
        } else {
          if (!hasPreferences) {
            this.saveSettings();
          }
          this.publishDesktopState();
          this.updateFrameExtensions();
        }
      })
      .catch(() => this.notify('无法连接桌面宿主，请重启应用。'));
  };

  install = () => {
    if (!this.desktop) {
      return;
    }
    this.subscribeSnapshot();
    this.subscribeCommands();
    this.handshake();
  };
};
