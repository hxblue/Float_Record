'use strict';

// Dependencies are injected by app.js; methods stay bound for DOM/media callbacks.
window.FloatRecord.CompletionController = class CompletionController {
  constructor({
    $,
    completeDictation,
    audioCodec,
    cleanupCapture,
    desktop,
    formatTime,
    freezeTimer,
    labels,
    notify,
    openSettings,
    renderFiles,
    setPhase,
    state,
  }) {
    this.$ = $;
    this.completeDictation = completeDictation;
    this.audioCodec = audioCodec;
    this.cleanupCapture = cleanupCapture;
    this.desktop = desktop;
    this.formatTime = formatTime;
    this.freezeTimer = freezeTimer;
    this.labels = labels;
    this.notify = notify;
    this.openSettings = openSettings;
    this.renderFiles = renderFiles;
    this.setPhase = setPhase;
    this.state = state;
  }

  persistRecord = async (record, conversionError) => {
    let warning = '';
    if (this.desktop?.role !== 'float') {
      return '';
    }
    try {
      const result = await this.desktop.storeRecording({
        id: record.id,
        name: record.name,
        bytes: await record.blob.arrayBuffer(),
        conversionError,
      });
      record.cached = result.ok;
      if (result.ok && result.project?.status === 'failed') {
        warning += result.project.error;
      } else if (result.ok && result.project?.status === 'queued') {
        warning += '录音已归档到售前项目，转写进度请在售前项目中查看。';
      }
      if (!result.ok) {
        warning += '缓存写入失败，请下载保存。';
      } else if (result.handoff?.status === 'failed') {
        warning += '录音已保存，但外部交接失败，请检查 outbox 目录和日志。';
        this.$('handoffHint').textContent =
          `录音 ${record.id} 已保存；外部交接失败：${result.handoff.error}`;
      } else if (result.handoff?.status === 'published') {
        this.$('handoffHint').textContent =
          `已发布完成清单：${result.handoff.manifestPath}。不代表 DSH 已读取或转写。`;
      }
    } catch {
      warning += '缓存写入失败，请下载保存。';
    }
    return warning;
  };

  // One finalizer owns the Blob and save operation, even if a stop callback repeats.
  finishRecording = () => {
    if (this.pending) {
      return this.pending;
    }
    if (!this.state.recorder) {
      return Promise.resolve();
    }
    // MediaRecorder may stop without the UI requesting it. Saving still needs
    // the same stopping phase and frozen clock as an explicit stop.
    if (['recording', 'paused'].includes(this.state.phase)) {
      this.freezeTimer();
      this.setPhase('stopping');
    }
    this.pending = this.finalize().finally(() => {
      this.pending = null;
    });
    return this.pending;
  };

  async finishInput() {
    this.cleanupCapture();
    try {
      this.notify(await this.completeDictation());
    } catch (error) {
      this.notify('口述处理失败：' + error.message);
    } finally {
      this.state.recorder = null;
      this.state.chunks = [];
      this.setPhase('idle');
    }
  }

  finalize = async () => {
    if (this.state.inputId) {
      return this.finishInput();
    }
    const recorder = this.state.recorder;
    let blob = new Blob(this.state.chunks, { type: recorder.mimeType || 'audio/webm' });
    let extension = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
    this.cleanupCapture();
    let warning = '';
    let conversionError = null;
    const task = this.state.purpose === 'dictation';
    const transcript = task
      ? this.completeDictation().catch((error) => '口述草稿保存失败：' + error.message)
      : null;
    try {
      if (blob.size && this.state.recordingFormat === 'wav') {
        try {
          blob = await this.audioCodec.toWave(blob, AudioContext);
          extension = 'wav';
        } catch {
          warning = 'WAV 转换失败，已保留原始录音。';
          conversionError = 'WAV_CONVERSION_FAILED';
        }
      }
      const date = this.state.recordingStarted;
      const pad = (value) => String(value).padStart(2, '0');
      const name = `HJ_${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.${extension}`;
      if (blob.size) {
        const record = {
          id: crypto.randomUUID(),
          name,
          blob,
          url: URL.createObjectURL(blob),
          duration: this.formatTime(this.state.elapsed),
          source: this.labels[this.state.recordingSource],
          cached: false,
        };
        this.state.records.unshift(record);
        warning += await this.persistRecord(record, conversionError);
      }
    } finally {
      this.state.recorder = null;
      this.state.chunks = [];
      if (task) {
        warning = [warning, await transcript].filter(Boolean).join('。');
      }
      this.setPhase('idle');
      this.renderFiles();
      this.notify(
        warning ||
          (blob.size ? '录音已生成，可在文件列表中试听和下载。' : '本次没有捕获到音频数据。'),
      );
      if (!task && this.state.autoOpen && !this.state.closed && blob.size) {
        this.openSettings('files');
      }
    }
  };
};
