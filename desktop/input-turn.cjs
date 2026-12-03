'use strict';

const { CHANNELS } = require('../shared/contracts.js');

// A turn outlives the microphone while the user reviews or adds another segment.
class InputTurn {
  constructor(owner, helper, id) {
    Object.assign(this, {
      owner,
      helper,
      id,
      raw: '',
      live: '',
      edited: '',
      viewEdited: false,
      stage: 'connecting',
    });
    this.review = owner.session.snapshot.inputEnding === 'review';
  }

  get body() {
    return this.viewEdited ? this.edited : [this.raw, this.live].filter(Boolean).join('\n');
  }

  paint() {
    this.owner.popover?.update(this);
  }

  notify(message) {
    this.owner.transport.send(this.owner.session.floating, CHANNELS.command, {
      kind: 'notify',
      message,
    });
  }

  start() {
    this.editRequest = null;
    this.delivery = null;
    this.edited = '';
    this.viewEdited = false;
    this.hint = '';
    this.stage = 'connecting';
    this.owner.send('input-start', this.id);
    this.paint();
  }

  caption(text) {
    this.live = text;
    this.paint();
  }

  complete(raw, incomplete) {
    this.delivery ||= this.finalize(raw, incomplete);
    return this.delivery;
  }

  async finalize(raw, incomplete) {
    this.raw = [this.raw, raw].filter(Boolean).join('\n');
    this.live = '';
    if (this.lost || incomplete || this.owner.helper !== this.helper) {
      return this.save();
    }
    if (this.review) {
      this.stage = 'settling';
      this.paint();
      return { ok: true, message: '口述已暂停' };
    }
    this.stage = 'organizing';
    this.paint();
    try {
      const { body } = await this.owner.tasks.actions.organize({ body: this.raw }, 'input');
      this.edited = body;
      this.viewEdited = true;
    } catch {
      this.hint = '整理暂不可用，已保留原话。';
    }
    return this.insert();
  }

  async insert() {
    const body = this.body;
    this.editRequest = null;
    this.stage = 'writing';
    this.paint();
    if (
      !this.lost &&
      !this.unavailable &&
      this.owner.helper === this.helper &&
      this.owner.owns(this.id) &&
      (await this.helper.fill(this.id, body))
    ) {
      this.stage = 'done';
      return { ok: true, message: (this.hint || '') + '文字已填入，请自行发送' };
    }
    return this.save();
  }

  save() {
    const body = this.body.trim();
    if (body && this.stage !== 'done') {
      const draft = this.owner.tasks.store().appendSpeech(this.id, this.id, body);
      this.owner.tasks.notify({ kind: 'dictated-draft', draft, text: body });
    }
    this.stage = 'done';
    return { ok: true, message: body ? '已另存至任务面板，请在草稿中查看' : '本次没有识别到文字' };
  }

  async organize() {
    if (this.edited) {
      this.viewEdited = !this.viewEdited;
      this.paint();
      return;
    }
    const request = Symbol();
    this.editRequest = request;
    this.hint = '';
    this.paint();
    try {
      const { body } = await this.owner.tasks.actions.organize({ body: this.raw }, 'input');
      if (this.editRequest === request) {
        this.edited = body;
        this.viewEdited = true;
      }
    } catch {
      if (this.editRequest === request) {
        this.hint = '整理失败，可用原话或重试';
      }
    } finally {
      if (this.editRequest === request) {
        this.editRequest = null;
        this.paint();
      }
    }
  }

  idle() {
    if (this.stage !== 'done' && this.body && (this.lost || !this.review || this.live)) {
      this.stash();
    } else if (this.stage !== 'done' && this.review && this.raw) {
      this.stage = 'review';
      this.helper.command('wait ' + this.id);
      this.paint();
    } else {
      this.finish();
    }
  }

  finish() {
    this.editRequest = null;
    if (this.owner.capture !== this) {
      return;
    }
    this.helper.command('reset ' + this.id);
    this.owner.capture = null;
    this.owner.popover?.hide();
  }

  interrupt() {
    this.lost = true;
    if (this.stage === 'review' || this.stage === 'settling') {
      this.stash();
    } else if (this.stage !== 'done') {
      this.owner.send('input-stop', this.id);
    }
  }

  stash() {
    try {
      this.notify(this.save().message);
      this.finish();
    } catch {
      this.editRequest = null;
      this.lost = true;
      this.hint = '保存失败，请重试存草稿';
      this.stage = 'review';
      this.paint();
    }
  }

  async action(kind) {
    if (kind === 'pause' && this.stage === 'recording') {
      this.review = true;
      this.owner.send('input-stop', this.id);
      return;
    }
    if (this.stage !== 'review') {
      return;
    }
    if (kind === 'save' || (this.lost && kind === 'insert')) {
      this.stash();
    } else if (kind === 'resume' && !this.lost) {
      this.helper.command('listen ' + this.id);
      this.start();
    } else if (kind === 'organize' && !this.editRequest) {
      await this.organize();
    } else if (kind === 'insert') {
      try {
        this.notify((await this.insert()).message);
        this.finish();
      } catch {
        this.hint = '填入未核实，请存草稿';
        this.lost = true;
        this.stage = 'review';
        this.paint();
      }
    }
  }
}
module.exports = { InputTurn };
