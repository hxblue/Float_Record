'use strict';
(() => {
  const formats = {
    webm: ['audio/webm;codecs=opus', 'audio/webm'],
    ogg: ['audio/ogg;codecs=opus', 'audio/ogg'],
    m4a: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'],
  };
  function mimeFor(format, Recorder) {
    const candidates = format === 'wav' ? Object.values(formats).flat() : formats[format] || [];
    return candidates.find((mime) => Recorder?.isTypeSupported(mime));
  }
  function encodeWave(audio) {
    const channels = audio.numberOfChannels,
      frames = audio.length;
    if (
      !Number.isInteger(channels) ||
      channels < 1 ||
      channels > 32 ||
      frames * channels * 2 > 0xffffffff - 36
    ) {
      throw new Error('WAV 数据超出支持范围');
    }
    const bytes = frames * channels * 2;
    const buffer = new ArrayBuffer(44 + bytes),
      view = new DataView(buffer);
    const text = (offset, value) => {
      for (let i = 0; i < value.length; i++) {
        view.setUint8(offset + i, value.charCodeAt(i));
      }
    };
    text(0, 'RIFF');
    view.setUint32(4, 36 + bytes, true);
    text(8, 'WAVE');
    text(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, audio.sampleRate, true);
    view.setUint32(28, audio.sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, bytes, true);
    const data = Array.from({ length: channels }, (_, i) => audio.getChannelData(i));
    for (let f = 0, offset = 44; f < frames; f++) {
      for (let c = 0; c < channels; c++, offset += 2) {
        const sample = Math.max(-1, Math.min(1, data[c][f]));
        view.setInt16(offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
      }
    }
    return buffer;
  }
  async function toWave(blob, Context) {
    const context = new Context();
    try {
      return new Blob([encodeWave(await context.decodeAudioData(await blob.arrayBuffer()))], {
        type: 'audio/wav',
      });
    } finally {
      await context.close();
    }
  }
  const api = { mimeFor, encodeWave, toWave, formats };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    window.FloatAudio = api;
  }
})();
