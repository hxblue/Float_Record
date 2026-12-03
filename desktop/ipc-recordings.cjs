'use strict';

const { CHANNELS } = require('../shared/contracts.js');
const { completeRecording } = require('./handoff.cjs');

class RecordingHandlers {
  constructor({ fileClient, presales, send, session, store, trusted }) {
    this.presales = presales;
    this.fileClient = fileClient;
    this.send = send;
    this.session = session;
    this.store = store;
    this.trusted = trusted;
  }

  onFileAction = async (event, value) => {
    if (!this.fileClient(event) || !['delete', 'clear', 'download'].includes(value?.action)) {
      return;
    }
    const ids =
      value.action === 'clear'
        ? this.session.snapshot.records.map((record) => record.id)
        : this.idsFrom(value);
    if (value.action === 'download') {
      this.send(this.session.floating, CHANNELS.command, {
        kind: 'file-action',
        action: 'download',
        ids,
      });
      return;
    }
    const results = await this.store.remove(ids);
    this.send(this.session.floating, CHANNELS.command, {
      kind: 'file-action',
      action: 'delete',
      ids: results.filter((result) => result.ok).map((result) => result.id),
    });
    if (results.some((result) => !result.ok)) {
      this.send(
        event.sender === this.session.floating?.webContents
          ? this.session.floating
          : this.session.settings,
        CHANNELS.command,
        { kind: 'notify', message: '部分缓存删除失败，失败项目已保留。' },
      );
    }
  };

  onStoreRecording = async (event, value) => {
    if (!this.trusted(event, 'float') || this.session.snapshot.phase !== 'stopping') {
      return { ok: false, error: '当前状态不可写入录音' };
    }
    try {
      const binding = this.presales?.captureBinding;
      const result = await completeRecording({
        store: this.store,
        recording: value || {},
        storagePath: this.session.snapshot.storagePath,
        handoffEnabled:
          this.session.snapshot.handoffEnabled && this.session.snapshot.purpose !== 'dictation',
        outboxPath: this.session.snapshot.outboxPath,
        requestedFormat: this.session.snapshot.outputFormat,
      });
      if (this.presales && binding) {
        result.project = await this.presales.jobs.accept(
          this.store.entries.get(result.id),
          binding,
          result.id,
        );
      }
      if (result.handoff.status === 'failed') {
        console.error(`HANDOFF_PUBLISH_FAILED recordingId=${result.id}: ${result.handoff.error}`);
      } else if (result.handoff.status === 'published') {
        console.log(`HANDOFF_PUBLISHED recordingId=${result.id}: ${result.handoff.manifestPath}`);
      }
      return result;
    } catch (error) {
      console.error(`Recording cache failed recordingId=${value?.id || 'unknown'}:`, error.message);
      return { ok: false, error: error.message };
    }
  };

  onDownloadRecords = async (event, value) => {
    if (!this.trusted(event, 'float')) {
      return { ok: false, error: '无效请求' };
    }
    const ids = this.idsFrom(value);
    if (!ids.length) {
      return { ok: false, error: '请先选择录音' };
    }
    try {
      const cached = ids.filter((id) => this.store.entries.has(id));
      const fallback = Array.isArray(value.fallback)
        ? value.fallback.filter((record) => ids.includes(record?.id) && !cached.includes(record.id))
        : [];
      const results = [
        ...(await this.store.download(cached, this.session.snapshot.downloadPath)),
        ...(await this.store.exportBytes(fallback, this.session.snapshot.downloadPath)),
      ];
      const count = results.filter((result) => result.ok).length;
      const ok = count === ids.length;
      const result = {
        ok,
        count,
        error: ok ? '' : `${ids.length - count} 个文件未导出，请检查缓存和目录权限`,
      };
      this.send(this.session.settings, CHANNELS.command, {
        kind: 'notify',
        message: ok ? `已下载 ${count} 个文件。` : result.error,
      });
      return result;
    } catch (error) {
      this.send(this.session.settings, CHANNELS.command, {
        kind: 'notify',
        message: `下载失败：${error.message}`,
      });
      return { ok: false, error: error.message };
    }
  };

  idsFrom = (value) => {
    const ids = Array.isArray(value?.ids) ? value.ids : [value?.id];
    return [...new Set(ids)].filter((id) =>
      this.session.snapshot.records.some((record) => record.id === id),
    );
  };
}

module.exports = { RecordingHandlers };
