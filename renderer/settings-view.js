'use strict';

// Dependencies are injected by app.js; methods stay bound for DOM/media callbacks.
window.FloatRecord.SettingsView = class SettingsView {
  constructor({ $, desktop, notify, state }) {
    this.$ = $;
    this.desktop = desktop;
    this.notify = notify;
    this.state = state;
  }

  selectSettingsTab = (tab) => {
    const files = tab === 'files';
    this.$('preferencesView').hidden = files;
    this.$('filesView').hidden = !files;
    this.$('settingsTitle').textContent = files ? '录音文件' : '偏好设置';
    this.$('settingsTab').classList.toggle('is-selected', !files);
    this.$('settingsTab').setAttribute('aria-pressed', String(!files));
    this.$('filesTab').classList.toggle('is-selected', files);
    this.$('filesTab').setAttribute('aria-pressed', String(files));
  };

  positionSettings = () => {
    if (this.desktop) {
      return;
    }
    const rect = this.$('floatModule').getBoundingClientRect();
    const panel = this.$('settingsPanel');
    const width = Math.min(326, innerWidth - 24);
    let left = rect.left + 184;
    let top = rect.top;
    if (left + width > innerWidth - 12) {
      left = rect.left - width - 24;
      if (left < 12) {
        left = 12;
        top = rect.bottom + 20;
      }
    }
    panel.style.left = `${Math.max(12, Math.min(left, innerWidth - width - 12))}px`;
    panel.style.top = `${Math.max(12, Math.min(top, innerHeight - panel.offsetHeight - 12))}px`;
  };

  openSettings = (tab = 'settings') => {
    if (this.state.closed || this.state.phase !== 'idle') {
      return;
    }
    if (this.desktop?.role === 'float') {
      this.desktop.openSettings(tab).catch(() => this.notify('无法打开设置窗口。'));
      return;
    }
    this.state.previousFocus = document.activeElement;
    this.$('settingsPanel').hidden = false;
    this.$('openSettings').setAttribute('aria-expanded', 'true');
    this.selectSettingsTab(tab);
    this.positionSettings();
    this.$('closeSettings').focus({ preventScroll: true });
  };

  closeSettings = (restoreFocus = true) => {
    if (this.desktop?.role === 'settings') {
      this.resetPlayer();
      this.desktop.hideSettings();
      return;
    }
    this.$('settingsPanel').hidden = true;
    this.$('openSettings').setAttribute('aria-expanded', 'false');
    if (restoreFocus && !this.state.closed) {
      this.state.previousFocus?.focus({ preventScroll: true });
    }
  };

  resetPlayer = () => {
    const player = this.$('audioPlayer');
    player.pause();
    player.removeAttribute('src');
    player.load();
    player.hidden = true;
  };

  install = () => {
    this.$('closeSettings').addEventListener('click', () => this.closeSettings());
    this.$('settingsTab').addEventListener('click', () => this.selectSettingsTab('settings'));
    this.$('filesTab').addEventListener('click', () => this.selectSettingsTab('files'));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.$('settingsPanel').hidden) {
        this.closeSettings();
      }
    });
  };
};
