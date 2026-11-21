'use strict';

const { AudioSmoke } = require('./audio-smoke.cjs');
const { SmokeSupport } = require('./support.cjs');
const { WindowSmoke } = require('./window-smoke.cjs');

function createSmoke(options) {
  const {
    session,
    store,
    audioSmoke,
    handoffSmoke,
    visualCheck,
    moveFloating,
    resizeFloating,
    setIgnoring,
    openSettings,
  } = options;
  const smokeSupport = new SmokeSupport({ session, visualCheck });
  const audioSmokeRunner = new AudioSmoke({
    session,
    store,
    visualCheck,
    openSettings,
    waitFor: smokeSupport.waitFor,
    captureCheck: smokeSupport.captureCheck,
  });
  const windowSmoke = new WindowSmoke({
    session,
    store,
    audioSmoke,
    handoffSmoke,
    visualCheck,
    moveFloating,
    resizeFloating,
    setIgnoring,
    openSettings,
    waitFor: smokeSupport.waitFor,
    captureCheck: smokeSupport.captureCheck,
    runAudioSmoke: audioSmokeRunner.runAudioSmoke,
  });
  return {
    runSmoke: windowSmoke.runSmoke,
    finishSmoke: smokeSupport.finishSmoke,
    waitFor: smokeSupport.waitFor,
    captureCheck: smokeSupport.captureCheck,
  };
}
module.exports = { createSmoke };
