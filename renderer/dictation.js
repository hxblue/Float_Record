'use strict';

window.FloatRecord.Dictation = class Dictation {
  constructor({ $, desktop, state }) {
    Object.assign(this, { $, desktop, state });
    this.tail = Promise.resolve();
    this.segment = null;
    desktop?.onCaption?.(this.caption);
  }
  begin(inputId) {
    this.state.dictationId = inputId || crypto.randomUUID();
    this.text = '';
    this.warning = '';
    this.tail = Promise.resolve();
    this.$('dictationText').textContent = '正在连接实时转写…';
  }
  caption = (update) => {
    const segment = this.segment;
    if (!segment || update.id !== segment.id) {
      return;
    }
    if (update.error) {
      this.warning = update.error;
    } else {
      segment.final = update.final;
      segment.partial = update.partial;
    }
    this.paint();
  };
  paint() {
    const segment = this.segment;
    const content = this.text + (segment?.final || '') + (segment?.partial || '');
    const view = this.$('dictationText');
    view.textContent = [content, this.warning].filter(Boolean).join('\n') || '请说出任务内容…';
    view.scrollTop = view.scrollHeight;
  }
  async open() {
    await this.tail;
    this.warning = '';
    const segment = { id: crypto.randomUUID(), final: '', partial: '' };
    this.segment = segment;
    const result = await this.desktop.startDictation(segment.id);
    if (!result.ok) {
      this.segment = null;
      throw new Error(result.error);
    }
    this.paint();
  }
  attach() {
    const segment = this.segment;
    const context = this.state.context;
    // The same mic track feeds the local recorder. A fresh node per segment excludes buffered pause audio.
    const source = context.createMediaStreamSource(this.state.streams[0]);
    const processor = context.createScriptProcessor(1024, 1, 1);
    const silence = context.createGain();
    silence.gain.value = 0;
    this.detach = () => {
      processor.onaudioprocess = null;
      source.disconnect();
      processor.disconnect();
      silence.disconnect();
    };
    processor.onaudioprocess = ({ inputBuffer }) => {
      if (this.segment !== segment || this.state.phase !== 'recording') {
        return;
      }
      const pcm = Int16Array.from(inputBuffer.getChannelData(0), (v) =>
        Math.round(Math.max(-1, Math.min(1, v)) * 32767),
      );
      this.desktop.dictationAudio({ id: segment.id, bytes: new Uint8Array(pcm.buffer) });
    };
    source.connect(processor);
    processor.connect(silence);
    silence.connect(context.destination);
  }
  seal() {
    this.detach?.();
    this.detach = null;
    const segment = this.segment;
    if (!segment || segment.closing) {
      return this.tail;
    }
    segment.closing = true;
    this.tail = this.desktop
      .endDictation(segment.id)
      .then((result) => {
        if (!result.ok) {
          this.warning = result.error;
        }
        const text = result.ok ? result.text : segment.final + segment.partial;
        this.text += text;
        this.segment = null;
        this.paint();
      })
      .catch((error) => {
        this.warning = error.message;
        this.text += segment.final + segment.partial;
        this.segment = null;
        this.paint();
      });
    return this.tail;
  }
  async complete() {
    await this.seal();
    if (!this.text.trim()) {
      return this.warning || '本次没有识别到文字';
    }
    const result = await this.desktop.saveDictation({
      id: this.state.dictationId,
      body: this.text,
      incomplete: Boolean(this.warning),
    });
    if (!result.ok) {
      return '口述草稿保存失败：' + result.error;
    }
    return [this.warning, result.message || '口述稿已存入任务面板'].filter(Boolean).join('。');
  }
};
