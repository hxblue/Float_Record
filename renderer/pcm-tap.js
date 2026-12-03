'use strict';

// Average each input interval at its source rate. Carry the phase across callbacks
// so 44.1/48 kHz streams neither drift nor change the local recorder's sample rate.
window.FloatRecord.PcmTap = class PcmTap {
  constructor(sampleRateHz, send) {
    this.sampleRateHz = sampleRateHz;
    this.send = send;
    this.phase = 0;
    this.sum = 0;
    this.count = 0;
  }

  process(samples) {
    const result = [];
    for (const value of samples) {
      this.sum += Number.isFinite(value) ? value : 0;
      this.count++;
      this.phase += 16000;
      while (this.phase >= this.sampleRateHz) {
        const sample = Math.max(-1, Math.min(1, this.sum / this.count));
        result.push(Math.round(sample * (sample < 0 ? 32768 : 32767)));
        this.phase -= this.sampleRateHz;
      }
      if (this.phase < 16000) {
        this.sum = 0;
        this.count = 0;
      }
    }
    return new Uint8Array(Int16Array.from(result).buffer);
  }

  attach(context, stream, active) {
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    const silence = context.createGain();
    silence.gain.value = 0;
    processor.onaudioprocess = ({ inputBuffer }) => {
      if (active()) {
        this.send(this.process(inputBuffer.getChannelData(0)));
      }
    };
    source.connect(processor);
    processor.connect(silence);
    silence.connect(context.destination);
    this.detach = () => {
      processor.onaudioprocess = null;
      source.disconnect();
      processor.disconnect();
      silence.disconnect();
    };
  }
};
