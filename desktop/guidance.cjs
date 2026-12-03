'use strict';

const { randomUUID } = require('node:crypto');

const { GUIDANCE_PHASES } = require('../shared/contracts.js');
const { serviceConfiguration } = require('./presales/cloud.cjs');
const { HintEngine } = require('./presales/hint-engine.cjs');
const { UUID } = require('./presales/store.cjs');
const { streamAsr } = require('./stream-asr.cjs');

const EARLY_AUDIO_LIMIT_BYTES = 16000 * 2 * 5;

class Guidance {
  constructor({ session, transport, readCapture, view, services = {} }) {
    Object.assign(this, { session, transport, readCapture, view });
    this.services = {
      configuration: serviceConfiguration,
      connect: (report, key) => streamAsr(report, undefined, key),
      ...services,
    };
    this.closing = new Set();
    this.snapshot = { status: GUIDANCE_PHASES.ENDED, hint: '', quote: '' };
  }

  capture(purpose) {
    this.reset();
    this.context = null;
    if (purpose !== 'recording') {
      return;
    }
    let capture;
    try {
      capture = this.readCapture();
    } catch {
      this.report({
        status: GUIDANCE_PHASES.UNAVAILABLE,
        projectId: null,
        projectName: '',
        error: '项目参考资料不可用，录音仍会继续。',
      });
      return;
    }
    if (capture?.binding?.guidance) {
      const project = capture.project;
      this.context = {
        id: randomUUID(),
        projectId: project.id,
        name: project.name,
        company: project.company,
        document: structuredClone(project.documents.at(-1)),
      };
    }
  }

  allowed(event) {
    return this.transport.trusted(event, 'float') && this.session.snapshot.purpose === 'recording';
  }

  report(update) {
    this.snapshot = { ...this.snapshot, ...update };
    this.view.update(this.snapshot);
  }

  open = (event, id) => {
    if (
      !this.allowed(event) ||
      !UUID.test(id) ||
      !['starting', GUIDANCE_PHASES.PAUSED].includes(this.session.snapshot.phase)
    ) {
      return { ok: false, error: '当前不能开启沟通提示。' };
    }
    if (!this.context) {
      return { ok: true, enabled: false };
    }
    const context = this.context;
    try {
      if (!context.document?.content) {
        throw new Error('请先保存项目参考文档，录音仍会继续。');
      }
      const config = this.services.configuration();
      if (!config.asrKey) {
        throw new Error('沟通提示需要配置百炼识别服务，录音仍会继续。');
      }
      this.cancelStreams();
      this.engine ||= new HintEngine(
        context,
        config.cloud,
        (update) => {
          if (this.context === context) {
            this.report(update);
          }
        },
        this.services,
      );
      this.engine.resume();
      this.startSegment(id, config.asrKey);
      return { ok: true, enabled: true };
    } catch (error) {
      this.cancelStreams();
      this.engine?.pause();
      this.report({
        status: GUIDANCE_PHASES.UNAVAILABLE,
        error: error.message,
        projectId: context.projectId,
        projectName: context.name,
        documentVersion: context.document?.version,
      });
      return { ok: false, error: error.message };
    }
  };

  startSegment(id, key) {
    const segment = { id, early: [], earlyBytes: 0, ready: false, prefix: this.engine.speech };
    this.segment = segment;
    this.report({
      status: GUIDANCE_PHASES.CONNECTING,
      segmentId: id,
      error: '',
      projectId: this.context.projectId,
      projectName: this.context.name,
      documentVersion: this.context.document.version,
      source: this.session.snapshot.source,
      ...this.engine.state(),
    });
    segment.stream = this.services.connect((update) => {
      if (this.segment !== segment) {
        return;
      }
      if (update.error) {
        this.fail(segment);
      } else if (update.final) {
        this.engine.observe([segment.prefix, update.final].filter(Boolean).join('\n'));
      }
    }, key);
    segment.stream.ready
      .then(() => {
        if (this.segment !== segment) {
          return;
        }
        segment.ready = true;
        for (const bytes of segment.early) {
          segment.stream.push(bytes);
        }
        segment.early = [];
        segment.earlyBytes = 0;
        this.report({ status: GUIDANCE_PHASES.LISTENING });
      })
      .catch(() => this.fail(segment));
  }

  fail(segment) {
    if (this.segment !== segment) {
      return;
    }
    this.segment = null;
    this.engine?.pause();
    segment.stream?.cancel();
    this.report({
      ...this.engine?.state(),
      status: GUIDANCE_PHASES.UNAVAILABLE,
      error: '沟通提示连接中断，录音继续；暂停后恢复可重连提示。',
    });
  }

  pcm = (event, value) => {
    const segment = this.segment;
    if (
      !this.allowed(event) ||
      this.session.snapshot.phase !== 'recording' ||
      !segment ||
      value?.id !== segment.id ||
      !(value.bytes instanceof Uint8Array) ||
      value.bytes.length === 0 ||
      value.bytes.length > 8192 ||
      value.bytes.length % 2
    ) {
      return;
    }
    if (!segment.ready) {
      segment.earlyBytes += value.bytes.length;
      if (segment.earlyBytes > EARLY_AUDIO_LIMIT_BYTES) {
        this.fail(segment);
      } else {
        segment.early.push(value.bytes);
      }
    } else if ((segment.stream.socket?.bufferedAmount || 0) > EARLY_AUDIO_LIMIT_BYTES) {
      this.fail(segment);
    } else {
      try {
        segment.stream.push(value.bytes);
      } catch {
        this.fail(segment);
      }
    }
  };

  end = (event, value) => {
    if (
      !this.allowed(event) ||
      ![GUIDANCE_PHASES.PAUSED, GUIDANCE_PHASES.ENDED].includes(value?.reason)
    ) {
      return { ok: false, error: '无效的提示收尾请求。' };
    }
    if (this.segment?.id !== value.id) {
      return { ok: true };
    }
    this.seal(value.reason);
    return { ok: true };
  };

  seal(status) {
    this.engine?.pause();
    const segment = this.segment;
    this.segment = null;
    if (segment?.stream) {
      this.closing.add(segment.stream);
      segment.stream.ready
        .then(() => segment.stream.finish())
        .catch(() => undefined)
        .finally(() => this.closing.delete(segment.stream));
    }
    this.report({ ...this.engine?.state(), status });
    if (status === GUIDANCE_PHASES.ENDED) {
      this.view.hide();
    }
  }

  phase(phase) {
    if (this.context && [GUIDANCE_PHASES.PAUSED, 'stopping', 'idle'].includes(phase)) {
      this.seal(phase === GUIDANCE_PHASES.PAUSED ? GUIDANCE_PHASES.PAUSED : GUIDANCE_PHASES.ENDED);
    }
    if (phase === 'idle') {
      this.cancelStreams();
    }
  }

  cancelStreams() {
    const segment = this.segment;
    this.segment = null;
    segment?.stream?.cancel();
    for (const stream of this.closing) {
      stream.cancel();
    }
    this.closing.clear();
  }

  reset = () => {
    this.cancelStreams();
    this.engine?.close();
    this.engine = null;
    this.context = null;
    this.snapshot = { status: GUIDANCE_PHASES.ENDED, hint: '', quote: '' };
    this.view.update(this.snapshot);
    this.view.hide();
  };
}

module.exports = { Guidance };
