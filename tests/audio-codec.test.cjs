'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { encodeWave, mimeFor, toWave } = require('../audio-codec.js');

test('PCM WAV has a RIFF header, correct channel interleave, clipping and sample rate', () => {
  const channels = [new Float32Array([-2, 0, 1]), new Float32Array([0.5, -1, 2])];
  const bytes = encodeWave({
    numberOfChannels: 2,
    length: 3,
    sampleRate: 48000,
    getChannelData: (i) => channels[i],
  });
  const buffer = Buffer.from(bytes),
    view = new DataView(bytes);
  assert.equal(buffer.subarray(0, 4).toString(), 'RIFF');
  assert.equal(buffer.subarray(8, 12).toString(), 'WAVE');
  assert.equal(view.getUint32(4, true), 48);
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getUint32(28, true), 192000);
  assert.equal(view.getUint32(40, true), 12);
  assert.deepEqual(
    Array.from({ length: 6 }, (_, i) => view.getInt16(44 + i * 2, true)),
    [-32768, 16384, 0, -32768, 32767, 32767],
  );
});
test('WAV uses an actually supported capture container; unavailable native formats are omitted', () => {
  const oggOnly = { isTypeSupported: (mime) => mime === 'audio/ogg' };
  assert.equal(mimeFor('wav', oggOnly), 'audio/ogg');
  assert.equal(mimeFor('webm', oggOnly), undefined);
  assert.equal(mimeFor('m4a', oggOnly), undefined);
  assert.equal(mimeFor('invalid', oggOnly), undefined);
});
test('conversion closes its audio context on success and decode failure', async () => {
  let closed = 0;
  class Context {
    async decodeAudioData() {
      return {
        numberOfChannels: 1,
        length: 2,
        sampleRate: 16000,
        getChannelData: () => new Float32Array([0, 1]),
      };
    }

    async close() {
      closed++;
    }
  }
  const wav = await toWave(new Blob(['fake encoded source']), Context);
  assert.equal(wav.type, 'audio/wav');
  assert.equal(wav.size, 48);
  assert.equal(closed, 1);
  Context.prototype.decodeAudioData = async () => {
    throw new Error('bad stream');
  };
  await assert.rejects(toWave(new Blob(['bad']), Context), /bad stream/);
  assert.equal(closed, 2);
});
