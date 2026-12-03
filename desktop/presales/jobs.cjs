'use strict';

const { randomUUID } = require('node:crypto');

const { PROJECT_PHASES } = require('../../shared/contracts.js');

const { archiveRecording, originalPath, recordingFolder } = require('./archive.cjs');
const { prepareRecording } = require('./audio.cjs');
const { researchKey, serviceConfiguration, transcribeChunk } = require('./cloud.cjs');
const { reviseDocument } = require('./document.cjs');
const { researchCompany } = require('./research.cjs');

// One job owns each project. IDs and classification are immutable job inputs;
// cancellation is checked after every await, before committing a late result.
class ProjectJobs {
  constructor(store, notify, services = {}) {
    this.store = store;
    this.notify = notify;
    this.services = {
      prepare: prepareRecording,
      transcribe: transcribeChunk,
      revise: reviseDocument,
      configuration: serviceConfiguration,
      research: researchCompany,
      researchKey,
      ...services,
    };
    this.running = new Map();
    this.pendingArchives = new Map();
    this.closed = false;
    this.blocked = new Set();
  }

  archive(options) {
    const id = options.id || randomUUID();
    const key = options.projectId + ':' + id;
    if (this.pendingArchives.has(key)) {
      return this.pendingArchives.get(key);
    }
    const operation = archiveRecording({ store: this.store, ...options, id }).finally(() => {
      this.pendingArchives.delete(key);
    });
    this.pendingArchives.set(key, operation);
    return operation;
  }

  async accept(entry, binding, id) {
    if (!binding) {
      return { status: 'disabled' };
    }
    try {
      await this.archive({ ...binding, id, sourcePath: entry.path });
      this.pump(binding.projectId);
      return { status: PROJECT_PHASES.QUEUED, projectId: binding.projectId };
    } catch (error) {
      console.error('PROJECT_ARCHIVE_FAILED:', error.message);
      return {
        status: PROJECT_PHASES.FAILED,
        error: '项目归档失败，原录音已保留，请从售前项目导入录音。',
      };
    }
  }

  pump(projectId) {
    if (this.closed || this.running.has(projectId)) {
      return;
    }
    const recording = this.store
      .get(projectId)
      .recordings.find(
        (item) => item.status === PROJECT_PHASES.QUEUED && !this.blocked.has(item.id),
      );
    if (recording) {
      this.launch(projectId, (signal) => this.process(projectId, recording.id, signal));
    }
  }

  launch(projectId, work) {
    if (this.closed || this.running.has(projectId)) {
      throw new Error('该项目正在处理资料，请稍候。');
    }
    const controller = new AbortController();
    this.running.set(projectId, controller);
    const promise = Promise.resolve()
      .then(() => work(controller.signal))
      .catch((error) => {
        console.error('PROJECT_JOB_FAILED:', error.message);
      })
      .finally(() => {
        this.running.delete(projectId);
        this.notify();
        this.pump(projectId);
      });
    controller.completion = promise;
    this.notify();
    return promise;
  }

  async process(projectId, recordingId, signal) {
    const progress = (update) => {
      this.store.progress(projectId, recordingId, update);
      this.notify();
    };
    try {
      const config = this.services.configuration();
      if (!config.asrKey) {
        throw new Error('请配置百炼语音识别密钥后继续处理。');
      }
      const recording = this.store
        .get(projectId)
        .recordings.find((item) => item.id === recordingId);
      progress({ status: PROJECT_PHASES.PREPARING, error: '' });
      const chunks = await this.services.prepare(
        recordingFolder(this.store.directory, projectId, recordingId),
        originalPath(this.store.directory, projectId, recording),
        signal,
      );
      progress({ status: PROJECT_PHASES.TRANSCRIBING, total: chunks.length });
      for (const chunk of chunks) {
        await this.transcribe(projectId, recording, chunk, config.asrKey, signal);
        progress({ completed: chunks.indexOf(chunk) + 1 });
      }
      progress({ status: PROJECT_PHASES.UPDATING });
      await this.update(projectId, signal, config.cloud);
      signal.throwIfAborted();
      progress({ status: PROJECT_PHASES.DONE, error: '' });
    } catch (error) {
      this.blocked.add(recordingId);
      progress({
        status: signal.aborted ? PROJECT_PHASES.CANCELLED : PROJECT_PHASES.FAILED,
        error: signal.aborted ? '已停止，录音、转写和旧文档已保留。' : error.message,
      });
      throw error;
    }
  }

  async transcribe(projectId, recording, chunk, key, signal) {
    signal.throwIfAborted();
    if (
      this.store
        .get(projectId)
        .notes.some((note) => note.recordingId === recording.id && note.start === chunk.start)
    ) {
      return;
    }
    const result = await this.services.transcribe(chunk.filename, key, signal);
    signal.throwIfAborted();
    this.store.addNote(projectId, {
      text: result.trim() || '（本段未识别到语音）',
      recordingId: recording.id,
      start: chunk.start,
      end: chunk.end,
      kind: recording.kind,
      speaker: '录音转写（角色待核对）',
    });
  }

  async update(projectId, signal, cloud, force = false) {
    try {
      cloud ||= this.services.configuration().cloud;
      const project = this.store.get(projectId);
      const previous = project.documents.at(-1);
      if (
        !force &&
        previous?.origin === 'ai' &&
        project.notes.every((note) => previous.noteIds.includes(note.id))
      ) {
        return;
      }
      const result = await this.services.revise(project, cloud, signal);
      signal.throwIfAborted();
      this.store.saveDocument(projectId, result, previous?.version || 0);
    } catch (error) {
      this.store.commit(projectId, (project) => {
        project.documentError = signal.aborted ? '已停止，旧文档已保留。' : error.message;
      });
      throw error;
    }
  }

  retry(projectId, recordingId) {
    if (this.running.has(projectId)) {
      throw new Error('该项目正在处理资料。');
    }
    const recording = this.store.get(projectId).recordings.find((item) => item.id === recordingId);
    if (!recording || recording.status === PROJECT_PHASES.DONE) {
      throw new Error('请选择未完成的录音。');
    }
    this.store.progress(projectId, recordingId, { status: PROJECT_PHASES.QUEUED, error: '' });
    this.blocked.delete(recordingId);
    this.pump(projectId);
  }

  research(projectId) {
    this.store.get(projectId);
    return this.launch(projectId, async (signal) => {
      try {
        this.store.commit(projectId, (project) => {
          project.research = { status: PROJECT_PHASES.PREPARING, error: '' };
        });
        this.notify();
        const result = await this.services.research(
          this.store.get(projectId),
          this.services.researchKey(),
          signal,
        );
        signal.throwIfAborted();
        this.store.saveResearch(projectId, result);
      } catch (error) {
        this.store.commit(projectId, (project) => {
          project.research = {
            status: signal.aborted ? PROJECT_PHASES.CANCELLED : PROJECT_PHASES.FAILED,
            error: signal.aborted ? '已停止调研，档案和上次结果已保留。' : error.message,
          };
        });
        throw error;
      }
    });
  }

  cancel(projectId) {
    this.store.commit(projectId, (project) => {
      for (const recording of project.recordings) {
        if (recording.status === PROJECT_PHASES.QUEUED) {
          recording.status = PROJECT_PHASES.CANCELLED;
          recording.error = '已停止排队，原录音已保留，可手动继续。';
        }
      }
    });
    this.running.get(projectId)?.abort();
    this.notify();
  }

  close() {
    this.closed = true;
    for (const controller of this.running.values()) {
      controller.abort();
    }
  }
}

module.exports = { ProjectJobs };
