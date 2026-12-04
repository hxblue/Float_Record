'use strict';

window.FloatRecord.GuidanceController = class GuidanceController {
  constructor({ desktop, state, notify }) {
    Object.assign(this, { desktop, state, notify });
    this.available = Boolean(desktop?.startGuidance);
    this.generation = 0;
    const unsubscribe = desktop?.onGuidance?.((value) => {
      if (value.status === 'unavailable') {
        this.failedId = value.segmentId;
        if (this.id === value.segmentId) {
          this.tap?.detach();
          this.tap = null;
          this.id = null;
        }
      }
    });
    window.addEventListener('beforeunload', () => unsubscribe?.(), { once: true });
  }

  async open() {
    if (!this.available) {
      return;
    }
    const generation = ++this.generation;
    const id = crypto.randomUUID();
    try {
      const result = await this.desktop.startGuidance(id);
      if (generation !== this.generation) {
        if (result.enabled) {
          this.desktop.endGuidance({ id, reason: 'ended' }).catch(() => undefined);
        }
        return;
      }
      this.id = result.enabled && this.failedId !== id ? id : null;
      if (!result.ok) {
        this.notify('沟通提示暂不可用，录音继续：' + result.error);
      }
    } catch {
      this.id = null;
      this.notify('无法连接沟通提示，录音仍会保存。');
    }
  }

  attach(stream) {
    if (!this.id) {
      return;
    }
    const id = this.id;
    this.tap?.detach();
    this.tap = new window.FloatRecord.PcmTap(this.state.context.sampleRate, (bytes) => {
      if (bytes.length) {
        for (let offset = 0; offset < bytes.length; offset += 8192) {
          this.desktop.guidanceAudio({ id, bytes: bytes.subarray(offset, offset + 8192) });
        }
      }
    });
    this.tap.attach(
      this.state.context,
      stream,
      () =>
        this.id === id && this.state.phase === 'recording' && this.state.purpose === 'recording',
    );
  }

  resume(stream) {
    if (!this.available) {
      return;
    }
    this.open().then(() => {
      if (this.state.phase === 'recording' && this.state.purpose === 'recording') {
        this.attach(stream);
      } else {
        this.seal('ended');
      }
    });
  }

  seal(reason = 'ended') {
    ++this.generation;
    this.tap?.detach();
    this.tap = null;
    const id = this.id;
    this.id = null;
    if (id) {
      this.desktop.endGuidance({ id, reason }).catch(() => undefined);
    }
  }
};
