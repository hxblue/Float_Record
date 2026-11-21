'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { app } = require('electron');

class SmokeSupport {
  constructor({ session, visualCheck }) {
    this.session = session;
    this.visualCheck = visualCheck;
  }

  waitFor = async (check, label, timeout = 8000) => {
    const start = Date.now();
    while (!check()) {
      if (Date.now() - start > timeout) {
        throw new Error(`Timed out: ${label}; phase=${this.session.snapshot.phase}`);
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    }
  };

  captureCheck = async (win, name) => {
    if (!this.visualCheck) {
      return;
    }
    if (!this.session.visualDirectory) {
      this.session.visualDirectory = path.join(
        __dirname,
        '../../desktop/.diagnostics',
        'ui-prd-' + Date.now(),
      );
      fs.mkdirSync(this.session.visualDirectory, { recursive: true });
      console.log(`VISUAL_CHECK_DIR: ${this.session.visualDirectory}`);
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 400);
    });
    await win.webContents.executeJavaScript(
      `document.getAnimations().forEach(animation => { try { if (animation.effect.getTiming().iterations !== Infinity) animation.finish(); } catch {} }); void 0`,
    );
    await win.webContents.executeJavaScript(
      `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`,
    );
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(this.session.visualDirectory, name + '.png'), image.toPNG());
  };

  finishSmoke = (code) => {
    if (
      this.session.smokeFiles &&
      path.dirname(this.session.smokeFiles) === app.getPath('temp') &&
      path.basename(this.session.smokeFiles).startsWith('float-record-smoke-')
    ) {
      fs.rmSync(this.session.smokeFiles, { recursive: true, force: true });
    }
    clearTimeout(this.session.smokeTimeout);
    clearTimeout(this.session.poll);
    this.session.quitting = true;
    app.exit(code);
  };
}

module.exports = { SmokeSupport };
