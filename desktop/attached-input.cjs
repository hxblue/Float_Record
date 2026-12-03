'use strict';

const path = require('node:path');

const { CHANNELS } = require('../shared/contracts.js');
const { buildHelper, InputHelper } = require('./input-helper.cjs');
const { UUID } = require('./task-drafts.cjs');
const { InputTurn } = require('./input-turn.cjs');

const modes = new Set(['off', 'x1', 'x2', 'keyboard']);

class AttachedInput {
  constructor({ session, transport, tasks, preferences, popover }) {
    Object.assign(this, { session, transport, tasks, preferences, popover });
  }

  send(kind, id) {
    this.transport.send(this.session.floating, CHANNELS.command, { kind, id });
  }

  owns(id) {
    return Boolean(id && this.capture?.id === id);
  }

  event = (helper, kind, id, details = []) => {
    if (helper !== this.helper) {
      return;
    }
    if (kind === 'closed') {
      this.helper = null;
      this.session.snapshot.inputMode = 'off';
      this.session.snapshot.inputError = '快捷键已断开，可在设置中重新启用';
      this.transport.broadcast();
      this.capture?.interrupt();
    } else if (kind === 'start' && UUID.test(id)) {
      if (!this.capture && this.session.snapshot.phase === 'idle') {
        this.capture = new InputTurn(this, helper, id);
        this.capture.start();
        helper.command('watch ' + id + (this.capture.review ? ' review' : ' quick'));
      } else {
        helper.command('reset ' + id);
      }
    } else if (this.owns(id)) {
      if (kind === 'lost') {
        this.capture.interrupt();
      } else if (kind === 'stop') {
        this.send('input-stop', id);
      } else if (kind === 'resume') {
        this.capture.action('resume');
      } else if (kind === 'anchor') {
        this.capture.unavailable = details[0] === 'unavailable';
        this.popover?.anchor(this.capture, details);
      }
    }
  };

  state(phase, id) {
    const turn = this.capture;
    if (turn && phase === 'idle') {
      turn.idle();
    } else if (turn && !this.owns(id)) {
      turn.stash();
    } else if (turn && ['recording', 'stopping', 'paused'].includes(phase)) {
      turn.stage = phase;
      turn.paint();
    }
    this.helper?.command(phase === 'idle' ? 'enable' : 'busy');
  }

  complete(id, raw, incomplete) {
    if (!this.owns(id)) {
      throw new Error('输入框口述已结束');
    }
    return this.capture.complete(raw, incomplete);
  }

  setEnding(ending) {
    if (
      !['review', 'direct'].includes(ending) ||
      this.capture ||
      this.session.snapshot.phase !== 'idle'
    ) {
      return { ok: false, error: '请在口述结束后更改' };
    }
    const previous = this.session.snapshot.inputEnding;
    this.session.snapshot.inputEnding = ending;
    try {
      this.preferences.savePreferences();
      return { ok: true };
    } catch {
      this.session.snapshot.inputEnding = previous;
      return { ok: false, error: '设置保存失败' };
    } finally {
      this.transport.broadcast();
    }
  }

  async configure(mode, persist = true) {
    if (
      !modes.has(mode) ||
      this.configuring ||
      this.capture ||
      this.session.snapshot.phase !== 'idle'
    ) {
      return { ok: false, error: '请在空闲时选择输入快捷键' };
    }
    this.configuring = true;
    const snapshot = this.session.snapshot;
    const previous = this.helper ? snapshot.inputMode : 'off';
    let candidate;
    snapshot.inputError = '';
    try {
      if (mode === previous && this.helper) {
        return { ok: true };
      }
      if (mode !== 'off') {
        const dir = path.join(
          this.session.smokeFiles || path.dirname(this.session.configFile),
          'input-helper',
        );
        const exe = await buildHelper(dir);
        candidate = new InputHelper(exe, mode, this.event);
        await candidate.ready;
      }
      if (this.capture || snapshot.phase !== 'idle') {
        throw new Error('无法启用新绑定，请在录音结束后重试');
      }
      snapshot.inputMode = mode;
      if (persist) {
        this.preferences.savePreferences();
      }
      this.close();
      this.helper = candidate;
      this.helper?.command('enable');
      return { ok: true };
    } catch (error) {
      candidate?.close();
      snapshot.inputMode = this.helper ? previous : 'off';
      snapshot.inputError = error.message.startsWith('无法启用')
        ? error.message
        : '启动输入助手失败，请检查本机 .NET Framework';
      return { ok: false, error: snapshot.inputError };
    } finally {
      this.configuring = false;
      this.transport.broadcast();
    }
  }

  close() {
    if (this.capture?.body && this.capture.stage !== 'done') {
      this.capture.stash();
    }
    const helper = this.helper;
    this.helper = null;
    helper?.close();
  }
}
module.exports = { AttachedInput };
