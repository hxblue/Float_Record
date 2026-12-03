'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { screen } = require('electron');

const { CHANNELS, GUIDANCE_PHASES } = require('../shared/contracts.js');

const ENTRY = path.join(__dirname, '..', 'renderer', 'guidance.html');

class GuidanceWindow {
  constructor({ session, transport, smokeTest }) {
    Object.assign(this, { session, transport, smokeTest });
    this.snapshot = { status: GUIDANCE_PHASES.ENDED, hint: '', quote: '' };
  }

  trusted(event) {
    const win = this.session.guidance;
    return (
      !!win &&
      event.sender === win.webContents &&
      event.senderFrame === event.sender.mainFrame &&
      event.senderFrame.url === pathToFileURL(ENTRY).href
    );
  }

  update(snapshot) {
    this.snapshot = structuredClone(snapshot);
    this.transport.send(this.session.floating, CHANNELS.guidance, {
      segmentId: snapshot.segmentId,
      status: snapshot.status,
    });
    this.transport.send(this.session.projects, CHANNELS.guidance, this.snapshot);
    if (snapshot.status === GUIDANCE_PHASES.ENDED) {
      this.hide();
      return;
    }
    if (!this.session.guidance) {
      this.createWindow();
    }
    this.transport.send(this.session.guidance, CHANNELS.guidance, this.snapshot);
    this.loading
      .then(() => {
        if (
          !this.smokeTest &&
          this.session.guidance &&
          this.snapshot.status !== GUIDANCE_PHASES.ENDED
        ) {
          this.session.guidance.showInactive();
        }
      })
      .catch((error) => console.error('GUIDANCE_WINDOW_FAILED:', error.message));
  }

  createWindow() {
    const anchor = this.session.floating.getBounds();
    const area = screen.getDisplayMatching(anchor).workArea;
    const width = Math.min(520, area.width);
    const height = Math.min(240, area.height);
    const win = this.transport.baseWindow('guidance', {
      width,
      height,
      x: area.x + area.width - width,
      y: area.y + Math.min(12, area.height - height),
    });
    this.session.guidance = win;
    // The passive coach must never take focus from the call or intercept a click.
    win.setIgnoreMouseEvents(true);
    win.on('closed', () => {
      this.session.guidance = null;
    });
    this.loading = win.loadFile(ENTRY).catch((error) => {
      win.destroy();
      throw error;
    });
  }

  read = (event) =>
    this.trusted(event) || this.projectTrusted?.(event)
      ? { ok: true, ...this.snapshot }
      : { ok: false, code: 'ROLE', error: '无效的沟通提示窗口。' };

  hide() {
    this.session.guidance?.hide();
  }

  fit() {
    const win = this.session.guidance;
    if (!win || win.isDestroyed()) {
      return;
    }
    const area = screen.getDisplayMatching(this.session.floating.getBounds()).workArea;
    const width = Math.min(520, area.width);
    const height = Math.min(240, area.height);
    win.setBounds({
      x: area.x + area.width - width,
      y: area.y + Math.min(12, area.height - height),
      width,
      height,
    });
  }
}

module.exports = { GuidanceWindow };
