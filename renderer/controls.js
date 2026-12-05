'use strict';

// Dependencies are injected by app.js; methods stay bound for DOM/media callbacks.
window.FloatRecord.Controls = class Controls {
  constructor({
    $,
    closeSettings,
    desktop,
    frameInteractions,
    interaction,
    notify,
    openSettings,
    resetPlayer,
    startRecording,
    state,
    stopRecording,
    toggleRecording,
    updateFrameExtensions,
  }) {
    this.$ = $;
    this.closeSettings = closeSettings;
    this.desktop = desktop;
    this.frameInteractions = frameInteractions;
    this.interaction = interaction;
    this.notify = notify;
    this.openSettings = openSettings;
    this.resetPlayer = resetPlayer;
    this.startRecording = startRecording;
    this.state = state;
    this.stopRecording = stopRecording;
    this.toggleRecording = toggleRecording;
    this.updateFrameExtensions = updateFrameExtensions;
  }

  activateByKeyboard = (element, action) => {
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        action();
      }
    });
  };

  closeFloat = () => {
    if (this.state.phase !== 'idle') {
      return;
    }
    clearTimeout(this.state.clickTimer);
    if (this.desktop?.role === 'float') {
      this.desktop.close();
      return;
    }
    this.state.closed = true;
    this.stopRecording();
    this.$('floatModule').hidden = true;
    this.closeSettings(false);
    this.resetPlayer();
    this.$('restoreFloat').hidden = false;
    this.$('restoreFloat').focus();
  };

  activateMiddleRing = () => {
    if (this.interaction.suppressLogoClick) {
      return;
    }
    clearTimeout(this.state.clickTimer);
    if (this.state.phase === 'idle') {
      this.startRecording();
    } else {
      this.stopRecording();
    }
  };

  activateUpperRing = () => {
    if (this.interaction.suppressLogoClick) {
      return;
    }
    clearTimeout(this.state.clickTimer);
    if (this.state.phase === 'paused') {
      this.toggleRecording();
    } else if (this.state.phase === 'idle') {
      this.closeFloat();
    }
  };

  activateLowerRing = () => {
    if (this.interaction.suppressLogoClick) {
      return;
    }
    clearTimeout(this.state.clickTimer);
    if (this.state.phase === 'recording') {
      this.toggleRecording();
    } else if (this.state.phase === 'idle') {
      this.openSettings();
    }
  };

  installTaskRings = () => {
    const dictate = this.$('taskDictate');
    const record = () => {
      if (dictate.getAttribute('aria-disabled') === 'true' || this.interaction.suppressLogoClick) {
        return;
      }
      clearTimeout(this.state.clickTimer);
      if (this.state.phase === 'idle') {
        this.startRecording('dictation');
      } else {
        this.stopRecording();
      }
    };
    dictate.addEventListener('click', record);
    this.activateByKeyboard(dictate, record);
    this.installPanelRing(
      'taskDrafts',
      this.desktop?.openTasks && (() => this.desktop.openTasks('drafts')),
      '无法打开任务面板，请重试。',
    );
    this.installPanelRing(
      'openProjects',
      this.desktop?.openProjects && (() => this.desktop.openProjects()),
      '无法打开售前项目，请重试。',
    );
  };

  installPanelRing = (id, open, failureMessage) => {
    const control = this.$(id);
    const enabled = this.desktop?.role === 'float' && typeof open === 'function';
    control.setAttribute('aria-disabled', String(!enabled));
    control.setAttribute('tabindex', enabled ? '0' : '-1');
    if (!enabled) {
      return;
    }
    const activate = async () => {
      if (this.interaction.suppressLogoClick) {
        return;
      }
      clearTimeout(this.state.clickTimer);
      try {
        const result = await open();
        if (!result.ok) {
          this.notify(result.error || failureMessage);
        }
      } catch {
        this.notify(failureMessage);
      }
    };
    control.addEventListener('click', activate);
    this.activateByKeyboard(control, activate);
  };

  install = () => {
    this.installTaskRings();
    this.$('logoControl').addEventListener('click', (event) => {
      if (this.interaction.suppressLogoClick) {
        return;
      }
      if (event.detail === 0) {
        this.toggleRecording();
        return;
      }
      clearTimeout(this.state.clickTimer);
      if (event.detail > 1) {
        return;
      }
      this.state.clickTimer = setTimeout(this.toggleRecording, 300);
    });
    this.$('logoControl').addEventListener('dblclick', (event) => {
      event.preventDefault();
      clearTimeout(this.state.clickTimer);
      if (!this.interaction.suppressLogoClick) {
        this.stopRecording();
      }
    });
    this.$('closeFloat').addEventListener('click', this.activateUpperRing);
    this.activateByKeyboard(this.$('closeFloat'), this.activateUpperRing);
    this.$('openSettings').addEventListener('click', this.activateLowerRing);
    this.activateByKeyboard(this.$('openSettings'), this.activateLowerRing);
    [
      ['closeFloat', 'upper'],
      ['toggleCapture', 'middle'],
      ['openSettings', 'lower'],
      ['taskDictate', 'leftUpper'],
      ['taskDrafts', 'leftMiddle'],
      ['openProjects', 'leftLower'],
    ].forEach(([id, side]) => {
      const control = this.$(id);
      [
        ['pointerenter', 'pointer', true],
        ['pointerleave', 'pointer', false],
        ['focus', 'focus', true],
        ['blur', 'focus', false],
      ].forEach(([event, kind, active]) =>
        control.addEventListener(event, () => {
          this.frameInteractions[side][kind] = active;
          this.updateFrameExtensions();
        }),
      );
    });
    this.$('toggleCapture').addEventListener('click', this.activateMiddleRing);
    this.activateByKeyboard(this.$('toggleCapture'), this.activateMiddleRing);
    this.$('restoreFloat').addEventListener('click', () => {
      this.state.closed = false;
      this.$('floatModule').hidden = false;
      this.$('restoreFloat').hidden = true;
      this.$('logoControl').focus();
    });
  };
};
