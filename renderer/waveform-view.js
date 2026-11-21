'use strict';

// Dependencies are injected by app.js; methods stay bound for DOM/media callbacks.
window.FloatRecord.WaveformView = class WaveformView {
  constructor({ $, formatTime, state }) {
    this.$ = $;
    this.formatTime = formatTime;
    this.state = state;
    this.bars = Array.from({ length: 33 }, () => {
      const bar = document.createElement('i');
      this.$('waveform').append(bar);
      return bar;
    });
  }

  updateTimer = () => {
    if (this.state.phase === 'recording') {
      this.state.elapsed = (performance.now() - this.state.startedAt) / 1000;
    }
    this.$('timer').textContent = this.formatTime(this.state.elapsed);
  };

  startTimer = () => {
    clearInterval(this.state.timer);
    this.state.startedAt = performance.now() - this.state.elapsed * 1000;
    this.state.timer = setInterval(this.updateTimer, 100);
    this.updateTimer();
  };

  freezeTimer = () => {
    this.updateTimer();
    clearInterval(this.state.timer);
    this.state.timer = null;
  };

  animateWaveform = () => {
    cancelAnimationFrame(this.state.animation);
    this.state.animation = null;
    if (this.state.phase !== 'recording') {
      this.bars.forEach((bar) => {
        bar.style.height = '3px';
      });
      return;
    }
    if (!this.state.analyser) {
      return;
    }
    const spectrum = new Uint8Array(this.state.analyser.frequencyBinCount);
    const draw = () => {
      if (this.state.phase === 'recording') {
        this.state.analyser.getByteFrequencyData(spectrum);
        this.bars.forEach((bar, index) => {
          const bin = Math.min(
            spectrum.length - 1,
            Math.floor((index * spectrum.length) / this.bars.length),
          );
          bar.style.height = `${3 + (spectrum[bin] / 255) * 18}px`;
        });
      }
      this.state.animation = requestAnimationFrame(draw);
    };
    draw();
  };
};
