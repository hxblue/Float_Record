'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

class AudioSmoke {
  constructor({ captureCheck, openSettings, session, store, visualCheck, waitFor }) {
    this.captureCheck = captureCheck;
    this.openSettings = openSettings;
    this.session = session;
    this.store = store;
    this.visualCheck = visualCheck;
    this.waitFor = waitFor;
  }

  runAudioSmoke = async () => {
    const supported = await this.session.floating.webContents.executeJavaScript(
      `Array.from(document.getElementById('outputFormat').options).map(option => option.value)`,
    );
    console.log('SUPPORTED_OUTPUT_FORMATS: ' + supported.join(', '));
    const checkedFormats = [
      'webm',
      'wav',
      ...supported.filter((format) => ['ogg', 'm4a'].includes(format)),
    ];
    for (const format of checkedFormats) {
      await this.checkFormat(format);
    }
    await this.checkBatch(checkedFormats);
  };

  checkFormat = async (format) => {
    console.log('AUDIO_CHECK_FORMAT: ' + format);
    const previousCount = this.session.snapshot.records.length;
    const prepared = await this.session.floating.webContents.executeJavaScript(
      `window.floatDesktop.savePreferences({ source: 'mic', autoOpen: false, outputFormat: '${format}' }).then(ok => ({ok})).catch(error => ({error: error.message}))`,
    );
    assert.equal(prepared.ok, true, JSON.stringify(prepared));
    await this.session.floating.webContents.executeJavaScript(
      `document.getElementById('toggleCapture').dispatchEvent(new MouseEvent('click', {bubbles:true})); void 0`,
    );
    await this.waitFor(() => this.session.snapshot.phase === 'recording', 'fake microphone start');
    await new Promise((resolve) => {
      setTimeout(resolve, 650);
    });
    await this.checkPreviews(format);
    await this.session.floating.webContents.executeJavaScript(
      `document.getElementById('openSettings').dispatchEvent(new MouseEvent('click', {bubbles:true})); void 0`,
    );
    await this.waitFor(() => this.session.snapshot.phase === 'paused', 'fake microphone pause');
    await this.session.floating.webContents.executeJavaScript(
      `document.getElementById('closeFloat').dispatchEvent(new Event('pointerenter'))`,
    );
    await this.captureCheck(this.session.floating, 'paused-preview');
    await this.session.floating.webContents.executeJavaScript(
      `document.getElementById('closeFloat').dispatchEvent(new Event('pointerleave')); document.getElementById('closeFloat').dispatchEvent(new MouseEvent('click', {bubbles:true})); void 0`,
    );
    await this.waitFor(() => this.session.snapshot.phase === 'recording', 'fake microphone resume');
    await new Promise((resolve) => {
      setTimeout(resolve, 160);
    });
    await this.session.floating.webContents.executeJavaScript(
      `document.getElementById('toggleCapture').dispatchEvent(new MouseEvent('click', {bubbles:true})); void 0`,
    );
    await this.waitFor(
      () =>
        this.session.snapshot.phase === 'idle' &&
        this.session.snapshot.records.length === previousCount + 1,
      'cache finalization',
    );

    this.checkSavedFormat(format);
  };

  checkPreviews = async (format) => {
    await this.captureCheck(this.session.floating, format + '-recording');
    if (this.visualCheck && format === 'webm') {
      await this.session.floating.webContents.executeJavaScript(
        `document.getElementById('toggleCapture').dispatchEvent(new Event('pointerenter')); void 0`,
      );
      await this.captureCheck(this.session.floating, 'stop-action');
      await this.session.floating.webContents.executeJavaScript(
        `document.getElementById('toggleCapture').dispatchEvent(new Event('pointerleave')); void 0`,
      );
    }
    if (this.visualCheck && format === 'webm') {
      await this.session.floating.webContents.executeJavaScript(
        `document.getElementById('openSettings').dispatchEvent(new Event('pointerenter')); void 0`,
      );
      await this.captureCheck(this.session.floating, 'pause-action');
      await this.session.floating.webContents.executeJavaScript(
        `document.getElementById('openSettings').dispatchEvent(new Event('pointerleave')); void 0`,
      );
    }
  };

  checkSavedFormat = (format) => {
    const record = this.session.snapshot.records[0],
      entry = this.store.entries.get(record.id);
    assert.ok(entry, 'recording was persisted before idle');
    const bytes = fs.readFileSync(entry.path);
    assert.ok(bytes.length > 44);
    assert.ok(record.name.endsWith('.' + format));
    if (format === 'wav') {
      assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
      assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
      assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
    } else if (format === 'webm') {
      assert.equal(bytes.readUInt32BE(0), 0x1a45dfa3);
    } else if (format === 'm4a') {
      assert.equal(bytes.toString('ascii', 4, 8), 'ftyp');
    } else if (format === 'ogg') {
      assert.equal(bytes.toString('ascii', 0, 4), 'OggS');
    }
  };

  checkBatch = async (checkedFormats) => {
    await this.openSettings('files');
    await this.session.settings.webContents.executeJavaScript(
      `document.getElementById('selectAll').click()`,
    );
    await this.captureCheck(this.session.settings, 'files-selected');
    await this.session.settings.webContents.executeJavaScript(
      `document.getElementById('downloadSelected').click()`,
    );
    await this.waitFor(
      () => fs.readdirSync(this.session.snapshot.downloadPath).length === checkedFormats.length,
      'batch export',
    );
    await this.session.settings.webContents.executeJavaScript(
      `document.getElementById('downloadSelected').click()`,
    );
    await this.waitFor(
      () => fs.readdirSync(this.session.snapshot.downloadPath).length === checkedFormats.length * 2,
      'same-name batch export',
    );
    await this.session.settings.webContents.executeJavaScript(
      `document.getElementById('clearFiles').click()`,
    );
    await this.waitFor(() => this.session.snapshot.records.length === 0, 'batch delete');
    assert.equal(fs.readdirSync(this.session.snapshot.storagePath).length, 0);
    assert.equal(
      fs.readdirSync(this.session.snapshot.downloadPath).length,
      checkedFormats.length * 2,
    );
    const invalid = await this.session.settings.webContents.executeJavaScript(
      `window.floatDesktop.directory({ key: 'storagePath', path: 'relative' })`,
    );
    assert.equal(invalid.ok, false);
    const unauthorized = await this.session.settings.webContents.executeJavaScript(
      `window.floatDesktop.storeRecording({id:'forbidden',name:'HJ_1.wav',bytes:new Uint8Array([1])})`,
    );
    assert.equal(unauthorized.ok, false);
    console.log(
      'DESKTOP_AUDIO_SMOKE_OK: synthetic microphone; ' +
        checkedFormats.join('/') +
        ' containers verified; pause/resume; persistent cache; batch export without overwrite; batch deletion preserves exports; directory validation; sender rejection.',
    );
  };
}

module.exports = { AudioSmoke };
