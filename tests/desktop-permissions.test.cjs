'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { mediaAllowed } = require('../desktop/permissions.cjs');

test('only the local recorder can use the microphone while recording starts or runs', () => {
  const base = { permission: 'media', trusted: true, phase: 'starting', mediaTypes: ['audio'] };
  assert.equal(mediaAllowed(base), true);
  for (const phase of ['recording', 'paused']) {
    assert.equal(mediaAllowed({ ...base, phase }), true);
  }
  for (const override of [
    { trusted: false },
    { phase: 'idle' },
    { phase: 'stopping' },
    { mediaTypes: ['video'] },
    { mediaTypes: ['audio', 'video'] },
    { mediaTypes: [] },
    { permission: 'notifications' },
    { permission: 'geolocation' },
  ]) {
    assert.equal(mediaAllowed({ ...base, ...override }), false);
  }
  assert.equal(mediaAllowed({ ...base, mediaTypes: undefined, mediaType: 'audio' }), true);
  assert.equal(mediaAllowed({ ...base, mediaTypes: undefined, mediaType: 'unknown' }), false);
});
test('system capture is allowed only for a local system/all start request', () => {
  const base = {
    permission: 'display-capture',
    trusted: true,
    phase: 'starting',
    systemSource: true,
  };
  assert.equal(mediaAllowed(base), true);
  for (const override of [{ trusted: false }, { phase: 'idle' }, { systemSource: false }]) {
    assert.equal(mediaAllowed({ ...base, ...override }), false);
  }
});
