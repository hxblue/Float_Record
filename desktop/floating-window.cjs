'use strict';

const { app, screen } = require('electron');

const { CHANNELS } = require('../shared/contracts.js');
const geometry = require('./geometry.cjs');

class FloatingWindow {
  constructor({
    baseWindow,
    loadWindow,
    savePreferences,
    scheduleMouseTick,
    send,
    session,
    smokeTest,
  }) {
    this.baseWindow = baseWindow;
    this.loadWindow = loadWindow;
    this.savePreferences = savePreferences;
    this.scheduleMouseTick = scheduleMouseTick;
    this.send = send;
    this.session = session;
    this.smokeTest = smokeTest;
  }

  resizeFloating = (phase) => {
    clearTimeout(this.session.shrink);
    if (!this.session.floating || this.session.floating.isDestroyed()) {
      return;
    }
    const purpose = this.session.snapshot.purpose;
    const size = geometry.windowSize(phase, purpose, this.session.snapshot.inputAttached);
    const offset =
      purpose === 'dictation' && phase !== 'idle' ? size.width - geometry.SIZE.idle.width : 0;
    const resize = () => {
      if (!this.session.floating || this.session.floating.isDestroyed()) {
        return;
      }
      const bounds = this.session.floating.getBounds();
      if (bounds.width === size.width && bounds.height === size.height) {
        return;
      }
      const anchor = bounds.x + this.session.hubOffset - this.session.edgeShift;
      const target = { ...bounds, ...size, x: anchor - offset };
      const fitted = geometry.constrainToDisplays(
        target,
        screen.getAllDisplays().map((display) => display.bounds),
      );
      this.session.hubOffset = offset;
      this.session.edgeShift = offset ? fitted.x - target.x : 0;
      this.session.floating.setBounds(fitted);
    };
    // Keep the surface until the panel's closing animation has finished.
    if (
      phase === 'idle' &&
      !this.session.hubOffset &&
      this.session.floating.getBounds().width > size.width
    ) {
      this.session.shrink = setTimeout(resize, 360);
    } else {
      resize();
    }
  };

  createFloating = async () => {
    const area = this.session.savedPosition
      ? screen.getDisplayNearestPoint(this.session.savedPosition).workArea
      : screen.getPrimaryDisplay().workArea;
    this.session.floating = this.baseWindow(
      'float',
      geometry.constrainToDisplays(
        {
          x: this.session.savedPosition?.x ?? area.x + 32,
          y: this.session.savedPosition?.y ?? area.y + 32,
          ...geometry.SIZE.idle,
        },
        screen.getAllDisplays().map((display) => display.bounds),
      ),
    );
    this.session.ignoring = true;
    this.session.floating.setIgnoreMouseEvents(true, { forward: true });
    this.session.floating.on('close', (event) => {
      if (!this.session.quitting && this.session.snapshot.phase !== 'idle') {
        event.preventDefault();
        this.send(this.session.floating, CHANNELS.command, {
          kind: 'notify',
          message: '请先双击 Logo 结束录音，再关闭悬浮窗。',
        });
      }
    });
    this.session.floating.on('closed', () => {
      this.session.floating = null;
      this.session.tasks?.destroy();
      clearTimeout(this.session.poll);
      clearTimeout(this.session.shrink);
      clearTimeout(this.session.positionSave);
      if (this.session.settings && !this.session.settings.isDestroyed()) {
        this.session.settings.destroy();
      }
      if (!this.smokeTest) {
        app.quit();
      }
    });
    this.session.floating.on('move', () => {
      if (this.smokeTest) {
        return;
      }
      clearTimeout(this.session.positionSave);
      this.session.positionSave = setTimeout(() => {
        try {
          this.savePreferences();
        } catch (error) {
          console.error('Cannot save window position:', error.message);
        }
      }, 300);
    });
    await this.loadWindow(this.session.floating, 'float');
    // Windows can round the constructor width up before DPI initialization.
    // Reapply DIP bounds once the native surface has completed initialization.
    this.session.floating.setBounds({
      ...this.session.floating.getBounds(),
      ...geometry.windowSize(this.session.snapshot.phase),
    });
    // A non-topmost Windows taskbar can demote Electron's default floating level.
    if (!this.session.floating.isAlwaysOnTop()) {
      this.session.floating.setAlwaysOnTop(true, 'pop-up-menu');
    }
    this.scheduleMouseTick();
    if (!this.smokeTest) {
      this.session.floating.showInactive();
    }
  };
}

module.exports = { FloatingWindow };
