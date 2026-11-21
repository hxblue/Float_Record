'use strict';

const { CHANNELS } = require('../shared/contracts.js');
const { streamAsr } = require('./stream-asr.cjs');
const { UUID } = require('./task-drafts.cjs');

// Capture owns one recording ID. Each pause closes its own segment before resume opens another.
class Dictation {
  constructor({ session, transport, tasks, connect = streamAsr }) {
    Object.assign(this, { session, transport, tasks, connect });
    this.segment = null;
  }
  allowed(event) {
    return this.transport.trusted(event, 'float') && this.session.snapshot.purpose === 'dictation';
  }
  open = async (event, id) => {
    if (
      !this.allowed(event) ||
      !UUID.test(id) ||
      this.segment ||
      !['starting', 'paused'].includes(this.session.snapshot.phase)
    ) {
      return { ok: false, error: '当前无法开启转写' };
    }
    if (this.captureId !== this.session.snapshot.dictationId) {
      this.captureId = this.session.snapshot.dictationId;
      this.prefix = '';
    }
    const segment = { id, last: '' };
    this.segment = segment;
    try {
      segment.stream = this.connect((update) => {
        if (this.segment === segment) {
          if (!update.error) {
            segment.last = update.final + update.partial;
            this.tasks.previewSpeech(this.prefix + segment.last);
          }
          this.transport.send(this.session.floating, CHANNELS.caption, { id, ...update });
        }
      });
      await segment.stream.ready;
      return { ok: true };
    } catch (error) {
      if (this.segment === segment) {
        this.segment = null;
      }
      return { ok: false, error: error.message };
    }
  };
  pcm = (event, value) => {
    if (
      this.allowed(event) &&
      this.session.snapshot.phase === 'recording' &&
      this.segment &&
      this.segment.id === value?.id &&
      value.bytes instanceof Uint8Array &&
      value.bytes.byteLength > 0 &&
      value.bytes.byteLength <= 8192 &&
      value.bytes.byteLength % 2 === 0
    ) {
      this.segment.stream.push(value.bytes);
    }
  };
  finish = async (event, id) => {
    const segment = this.segment;
    if (!this.allowed(event) || !segment || segment.id !== id) {
      return { ok: false, error: '转写段已关闭' };
    }
    try {
      await segment.stream.ready;
      segment.last = await segment.stream.finish();
      return { ok: true, text: segment.last };
    } catch (error) {
      return { ok: false, error: error.message };
    } finally {
      if (this.segment === segment) {
        this.prefix += segment.last;
        this.tasks.previewSpeech(this.prefix);
        this.segment = null;
      }
    }
  };
  reset = () => {
    const segment = this.segment;
    this.segment = null;
    segment?.stream?.cancel();
    this.tasks.endSpeech();
  };
  save = (event, value) => {
    if (
      !this.allowed(event) ||
      this.session.snapshot.phase !== 'stopping' ||
      typeof value?.id !== 'string' ||
      !UUID.test(value.id) ||
      value.id !== this.session.snapshot.dictationId ||
      typeof value.body !== 'string' ||
      !value.body.trim()
    ) {
      return { ok: false, error: '没有可保存的口述草稿' };
    }
    try {
      this.tasks.commitSpeech(value.id, value.body);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  };
}

module.exports = { Dictation };
