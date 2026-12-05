'use strict';

const assert = require('node:assert/strict');

const { screen } = require('electron');

const { createDragController } = require('../../desktop/drag.cjs');
const geometry = require('../../desktop/geometry.cjs');

class WindowSmoke {
  constructor({
    audioSmoke,
    captureCheck,
    handoffSmoke,
    moveFloating,
    openSettings,
    resizeFloating,
    runAudioSmoke,
    session,
    setIgnoring,
    store,
    visualCheck,
    waitFor,
  }) {
    this.audioSmoke = audioSmoke;
    this.captureCheck = captureCheck;
    this.handoffSmoke = handoffSmoke;
    this.moveFloating = moveFloating;
    this.openSettings = openSettings;
    this.resizeFloating = resizeFloating;
    this.runAudioSmoke = runAudioSmoke;
    this.session = session;
    this.setIgnoring = setIgnoring;
    this.store = store;
    this.visualCheck = visualCheck;
    this.waitFor = waitFor;
  }

  checkSurface = async () => {
    assert.equal(this.session.ready.has('float'), true);
    assert.deepEqual(this.session.floating.getContentBounds(), this.session.floating.getBounds());
    assert.ok(Math.abs(this.session.floating.getBounds().width - 184) <= 1);
    assert.ok(Math.abs(this.session.floating.getBounds().height - 162) <= 1);
    assert.equal(this.session.floating.isAlwaysOnTop(), true);
    const hitTests = await this.session.floating.webContents.executeJavaScript(`(() => {
    const scale = .825;
    const at = (x, y) => document.elementFromPoint(8 + x * scale, 8 + y * scale);
    return { glass: [[80, 20], [35, 88], [80, 152]].every(([x, y]) => at(x, y)?.classList.contains('glass-body')),
      logo: !!at(80, 88)?.closest('#logoControl'),
      ring: !!at(140, 70)?.closest('.ring-segment'),
      project: !!at(50, 140)?.closest('#openProjects'),
      corner: !at(0, 0)?.closest('.hex-hub'),
      csp: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]') };
  })()`);
    assert.deepEqual(hitTests, {
      glass: true,
      logo: true,
      ring: true,
      project: true,
      corner: true,
      csp: true,
    });
    await this.captureCheck(this.session.floating, 'idle');
    if (this.visualCheck) {
      await this.session.floating.webContents.executeJavaScript(
        `document.getElementById('closeFloat').dispatchEvent(new Event('pointerenter')); void 0`,
      );
      await this.captureCheck(this.session.floating, 'close-action');
      await this.session.floating.webContents.executeJavaScript(
        `document.getElementById('closeFloat').dispatchEvent(new Event('pointerleave')); document.getElementById('toggleCapture').dispatchEvent(new Event('pointerenter')); void 0`,
      );
      await this.captureCheck(this.session.floating, 'start-action');
      await this.session.floating.webContents.executeJavaScript(
        `document.getElementById('toggleCapture').dispatchEvent(new Event('pointerleave')); document.getElementById('openProjects').dispatchEvent(new Event('pointerenter')); void 0`,
      );
      await this.captureCheck(this.session.floating, 'project-action');
      await this.session.floating.webContents.executeJavaScript(
        `document.getElementById('openProjects').dispatchEvent(new Event('pointerleave')); void 0`,
      );
    }
  };

  checkNativeDrag = () => {
    const original = this.session.floating.getBounds();
    this.session.floating.setPosition(original.x + 200, original.y + 100);
    assert.equal(this.session.floating.getBounds().x, original.x + 200);
    this.session.floating.setBounds({ ...original, ...geometry.SIZE.idle });
    // Replay the old read-modify-write path in the hidden test window to expose
    // fractional-DPI size feedback. Always restore canonical dimensions afterward.
    for (let distance = 1; distance <= 24; distance++) {
      this.session.floating.setBounds({
        ...this.session.floating.getBounds(),
        x: original.x + distance,
        y: original.y + distance,
      });
    }
    const legacySize = this.session.floating.getBounds();
    console.log(
      `DPI_DRAG_CHECK: scale=${screen.getDisplayMatching(original).scaleFactor}; old 24-step readback=${legacySize.width}x${legacySize.height}; canonical=184x162`,
    );
    this.session.floating.setBounds({ ...original, ...geometry.SIZE.idle });
    // Real native movement with deterministic screen-DIP samples, including a
    // stationary hold. No microphone or global input injection is involved.
    let sample = { x: original.x + 70, y: original.y + 70 },
      requests = 0;
    const nativeDrag = createDragController({
      readCursor: () => sample,
      readBounds: () => this.session.floating.getBounds(),
      move: (x, y) => {
        requests++;
        this.moveFloating(x, y);
      },
      onMoved: () => {},
    });
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]) {
      this.session.floating.setBounds({ ...original, ...geometry.SIZE.idle }, false);
      sample = { x: original.x + 70, y: original.y + 70 };
      nativeDrag.begin();
      for (let distance = 6; distance <= 64; distance++) {
        sample = { x: original.x + 70 + dx * distance, y: original.y + 70 + dy * distance };
        nativeDrag.tick();
        const actual = this.session.floating.getBounds();
        const expected = geometry.constrainToDisplays(
          { x: original.x + dx * distance, y: original.y + dy * distance, ...geometry.SIZE.idle },
          screen.getAllDisplays().map((display) => display.bounds),
        );
        assert.equal(actual.x, expected.x);
        assert.equal(actual.y, expected.y);
        // Windows encloses fractional physical edges on DIP readback. A one-DIP
        // rounding envelope is normal; cumulative growth is the regression.
        assert.ok(Math.abs(actual.width - 184) <= 1, `DPI size drift: ${actual.width}`);
        assert.ok(Math.abs(actual.height - 162) <= 1, `DPI size drift: ${actual.height}`);
      }
      const before = requests;
      for (let index = 0; index < 30; index++) {
        nativeDrag.tick();
      }
      assert.equal(requests, before);
      nativeDrag.end();
    }
    this.session.floating.setBounds({ ...original, ...geometry.SIZE.idle });
  };

  checkLifecycle = async () => {
    const original = this.session.floating.getBounds();
    this.session.snapshot.phase = 'recording';
    this.resizeFloating('recording');
    assert.ok(Math.abs(this.session.floating.getBounds().width - 386) <= 1);
    for (let distance = 1; distance <= 30; distance++) {
      this.moveFloating(original.x + distance, original.y + distance);
      assert.ok(Math.abs(this.session.floating.getBounds().width - 386) <= 1);
      assert.ok(Math.abs(this.session.floating.getBounds().height - 162) <= 1);
    }
    this.session.snapshot.phase = 'idle';
    this.resizeFloating('idle');
    await new Promise((resolve) => {
      setTimeout(resolve, 400);
    });
    assert.ok(Math.abs(this.session.floating.getBounds().width - 184) <= 1);
    await this.openSettings();
    assert.equal(this.session.ready.has('settings'), true);
    assert.notEqual(this.session.settings.id, this.session.floating.id);
    assert.ok(Math.abs(this.session.settings.getBounds().width - 326) <= 1);
    assert.ok(Math.abs(this.session.floating.getBounds().width - 184) <= 1);
    await this.captureCheck(this.session.settings, 'preferences');
    if (this.visualCheck) {
      await this.session.settings.webContents.executeJavaScript(
        `document.getElementById('settingsPanel').scrollTop = 10000; void 0`,
      );
      await this.captureCheck(this.session.settings, 'preferences-bottom');
      await this.session.settings.webContents.executeJavaScript(
        `document.getElementById('settingsPanel').scrollTop = 0; void 0`,
      );
    }
    this.session.settings.close();
    assert.equal(this.session.settings.isDestroyed(), false);
    this.session.snapshot.phase = 'recording';
    this.session.floating.close();
    assert.equal(this.session.floating.isDestroyed(), false);
    this.session.snapshot.phase = 'idle';
    this.setIgnoring(false);
    assert.equal(this.session.ignoring, false);
    this.setIgnoring(true);
    assert.equal(this.session.ignoring, true);
  };

  runSmoke = async () => {
    await this.checkSurface();
    this.checkNativeDrag();
    await this.checkLifecycle();
    await require('./task-panel.cjs').checkTaskPanel(this);
    if (this.audioSmoke) {
      await this.runAudioSmoke();
    }
    if (this.handoffSmoke) {
      await require('../native-handoff.cjs').run({
        floating: this.session.floating,
        settings: this.session.settings,
        snapshot: this.session.snapshot,
        store: this.store,
        root: this.session.smokeFiles,
        waitFor: this.waitFor,
        openSettings: this.openSettings,
      });
    }
    console.log(
      'DESKTOP_SMOKE_OK: six-segment ring; display-union drag limits; 184x162 DIP native floating window; four-direction native dragging and stationary deduplication; 386 DIP recording expansion; separate settings window; renderer IPC ready; click-through switching.',
    );
  };
}

module.exports = { WindowSmoke };
