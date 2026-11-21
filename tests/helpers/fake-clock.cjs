'use strict';

class FakeClock {
  now = 0;

  sequence = 0;

  timers = new Map();

  frames = new Map();

  setTimeout = (fn, ms = 0) => {
    const id = ++this.sequence;
    this.timers.set(id, { fn, at: this.now + ms });
    return id;
  };

  clearTimeout = (id) => {
    this.timers.delete(id);
  };

  setInterval = (fn, ms) => {
    const id = ++this.sequence;
    this.timers.set(id, { fn, at: this.now + ms, repeat: ms });
    return id;
  };

  clearInterval = this.clearTimeout;

  requestAnimationFrame = (fn) => {
    const id = ++this.sequence;
    this.frames.set(id, fn);
    return id;
  };

  cancelAnimationFrame = (id) => {
    this.frames.delete(id);
  };

  advance = (ms) => {
    const target = this.now + ms;
    while (true) {
      const next = [...this.timers.entries()]
        .filter(([, timer]) => timer.at <= target)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) {
        break;
      }
      const [id, timer] = next;
      this.now = timer.at;
      if (timer.repeat) {
        timer.at += timer.repeat;
      } else {
        this.timers.delete(id);
      }
      timer.fn();
    }
    this.now = target;
  };

  frame = () => {
    const pending = [...this.frames.values()];
    this.frames.clear();
    pending.forEach((fn) => fn(this.now));
  };

  flush = async () => {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
  };
}
module.exports = { FakeClock };
