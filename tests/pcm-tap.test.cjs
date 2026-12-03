'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

function tap(sampleRateHz) {
  const sandbox = { window: { FloatRecord: {} } };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../renderer/pcm-tap.js'), 'utf8'),
    sandbox,
  );
  return new sandbox.window.FloatRecord.PcmTap(sampleRateHz, () => {});
}

test('mixed audio is resampled without drift across 44.1 and 48 kHz callback boundaries', () => {
  for (const rate of [44100, 48000]) {
    const converter = tap(rate);
    const source = Float32Array.from({ length: rate }, () => 0.5);
    const chunks = [];
    for (let offset = 0; offset < source.length; offset += 4096) {
      chunks.push(Buffer.from(converter.process(source.subarray(offset, offset + 4096))));
    }
    const result = Buffer.concat(chunks);
    assert.equal(result.length, 16000 * 2);
    assert.equal(result.readInt16LE(0), 16384);
    assert.equal(result.readInt16LE(result.length - 2), 16384);
  }
});

test('PCM conversion clips, handles invalid samples and never touches input audio', () => {
  const source = Float32Array.of(-2, -1, 0, 1, 2, NaN);
  const before = source.slice();
  const result = Buffer.from(tap(16000).process(source));
  assert.deepEqual(
    Array.from({ length: 6 }, (_, index) => result.readInt16LE(index * 2)),
    [-32768, -32768, 0, 32767, 32767, 0],
  );
  assert.deepEqual(source, before);
});
