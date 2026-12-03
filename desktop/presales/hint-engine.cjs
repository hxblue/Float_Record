'use strict';

const { GUIDANCE_PHASES } = require('../../shared/contracts.js');
const { suggestHint } = require('./guidance-context.cjs');

// Coalesce confirmed speech during an in-flight request. Only pause/stop cancels
// it; aborting for every new clause would starve suggestions during a long turn.
class HintEngine {
  constructor(context, cloud, report, { suggest = suggestHint, minimumGapMs = 5500 } = {}) {
    Object.assign(this, { context, cloud, report, suggest, minimumGapMs });
    this.speech = '';
    this.hint = '';
    this.quote = '';
    this.status = GUIDANCE_PHASES.WAITING;
    this.lastRequestedAt = 0;
    this.paused = false;
    this.dirty = false;
    this.closed = false;
  }

  state() {
    return {
      hint: this.hint,
      quote: this.quote,
      hintStatus: this.status,
      excerpt: this.excerpt || false,
    };
  }

  observe(text) {
    const speech = text.slice(-5000);
    if (this.closed || this.paused || speech === this.speech) {
      return;
    }
    this.speech = speech;
    if (this.speech.replace(/[^\p{L}\p{N}]/gu, '').length < 6) {
      return;
    }
    this.dirty = true;
    this.schedule();
  }

  schedule() {
    if (this.timer || this.request || this.paused || this.closed || !this.dirty) {
      return;
    }
    const delayMs = Math.max(0, this.lastRequestedAt + this.minimumGapMs - Date.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      this.generate();
    }, delayMs);
  }

  async generate() {
    if (this.closed || this.paused) {
      return;
    }
    const controller = new AbortController();
    this.request = controller;
    this.lastRequestedAt = Date.now();
    this.dirty = false;
    this.status = GUIDANCE_PHASES.THINKING;
    this.report(this.state());
    try {
      const result = await this.suggest(
        this.context,
        { recent: this.speech.slice(-1800), previousHint: this.hint },
        this.cloud,
        controller.signal,
      );
      if (controller.signal.aborted || this.closed || this.paused) {
        return;
      }
      if (result) {
        this.hint = result.hint;
        this.quote = result.quote;
        this.excerpt = result.excerpt;
      }
      this.status = GUIDANCE_PHASES.WAITING;
      this.report(this.state());
    } catch {
      if (!controller.signal.aborted && !this.closed && !this.paused) {
        this.status = GUIDANCE_PHASES.UNAVAILABLE;
        this.report(this.state());
      }
    } finally {
      if (this.request === controller) {
        this.request = null;
      }
      this.schedule();
    }
  }

  pause() {
    this.paused = true;
    this.status = GUIDANCE_PHASES.WAITING;
    clearTimeout(this.timer);
    this.timer = null;
    this.request?.abort();
    this.request = null;
  }

  resume() {
    if (!this.closed) {
      this.paused = false;
    }
  }

  close() {
    this.closed = true;
    this.pause();
  }
}

module.exports = { HintEngine };
