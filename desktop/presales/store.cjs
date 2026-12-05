'use strict';

const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { PROJECT_PHASES } = require('../../shared/contracts.js');
const { publicUrl, publishResearchDocument, validateResearch } = require('./research.cjs');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const KINDS = ['unknown', 'customer', 'internal'];
const FINISHED = [PROJECT_PHASES.DONE, PROJECT_PHASES.FAILED, PROJECT_PHASES.CANCELLED];

function text(value, limit = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new Error('请填写完整且长度合适的内容。');
  }
  return value.trim();
}

function validateArchive(value) {
  if (value?.version !== 1 || !Array.isArray(value.projects)) {
    throw new Error('售前档案格式不支持，原文件已保留。');
  }
  if (
    value.binding &&
    (!UUID.test(value.binding.projectId) ||
      !KINDS.includes(value.binding.kind) ||
      (value.binding.guidance !== undefined && typeof value.binding.guidance !== 'boolean'))
  ) {
    throw new Error('项目关联无效，原文件已保留。');
  }
  for (const project of value.projects) {
    if (
      !UUID.test(project.id) ||
      !project.number ||
      !project.name ||
      !project.company ||
      ['notes', 'recordings', 'documents'].some((key) => !Array.isArray(project[key]))
    ) {
      throw new Error('售前档案不完整，原文件已保留。');
    }
    validateRecords(project);
    validateResearch(project);
    if (!project.documents.length) {
      publishResearchDocument(project);
    }
    if (project.research && !FINISHED.includes(project.research.status)) {
      project.research = {
        status: PROJECT_PHASES.FAILED,
        error: '上次企业调研被中断，旧结果已保留，可重新调研。',
      };
    }
    for (const recording of project.recordings) {
      if (!UUID.test(recording.id)) {
        throw new Error('录音编号无效，原文件已保留。');
      }
      if (!FINISHED.includes(recording.status)) {
        recording.status = PROJECT_PHASES.FAILED;
        recording.error = '上次处理被中断，请点击继续处理。';
      }
    }
  }
  if (value.binding && !value.projects.some((project) => project.id === value.binding.projectId)) {
    throw new Error('已关联的项目不存在，原档案已保留。');
  }
  return value;
}

function validateRecords(project) {
  for (const note of project.notes) {
    if (!UUID.test(note.id) || typeof note.text !== 'string' || !KINDS.includes(note.kind)) {
      throw new Error('沟通记录格式无效。');
    }
  }
  for (const document of project.documents) {
    if (
      !Number.isInteger(document.version) ||
      typeof document.content !== 'string' ||
      typeof document.title !== 'string' ||
      !Array.isArray(document.noteIds) ||
      !Array.isArray(document.evidence)
    ) {
      throw new Error('文档版本格式无效。');
    }
    for (const source of document.evidence) {
      if (
        source.kind !== undefined &&
        (!KINDS.includes(source.kind) ||
          project.notes.find((note) => note.id === source.noteId)?.kind !== source.kind)
      ) {
        throw new Error('文档依据来源类型无效，原文件已保留。');
      }
    }
  }
}

// Main is the sole writer. Mutate a clone, then atomically replace the archive;
// a failed write never exposes a partial in-memory update or replaces bad input.
class ProjectStore {
  constructor(directory) {
    this.directory = directory;
    this.filename = path.join(directory, 'presales.json');
    this.value = { version: 1, projects: [], binding: null };
    this.warning = '';
    try {
      this.value = validateArchive(JSON.parse(fs.readFileSync(this.filename, 'utf8')));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        this.warning = '售前档案无法读取，原文件已保留，请检查备份和磁盘。';
      }
    }
  }

  read() {
    return structuredClone(this.value);
  }

  get(id) {
    const project = this.value.projects.find((item) => item.id === id);
    if (!project) {
      throw new Error('项目已不可用，请重新选择。');
    }
    return structuredClone(project);
  }

  commit(id, change) {
    if (this.warning) {
      throw new Error(this.warning);
    }
    const next = this.read();
    const project = id ? next.projects.find((item) => item.id === id) : null;
    if (id && !project) {
      throw new Error('项目已不可用，请重新选择。');
    }
    const result = change(project, next);
    fs.mkdirSync(this.directory, { recursive: true });
    const temporary = this.filename + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
      fs.renameSync(temporary, this.filename);
    } finally {
      if (fs.existsSync(temporary)) {
        try {
          fs.unlinkSync(temporary);
        } catch (error) {
          console.error('PROJECT_STORE_CLEANUP_FAILED:', error.message);
        }
      }
    }
    this.value = next;
    return result;
  }

  create(value, isResearch = false) {
    return this.commit(null, (_project, next) => {
      const number = text(value?.number, 60);
      if (
        !/^[A-Za-z0-9_-]+$/.test(number) ||
        next.projects.some((item) => item.number.toLowerCase() === number.toLowerCase())
      ) {
        throw new Error('项目编号需唯一，且只含字母、数字、横线和下划线。');
      }
      const project = {
        id: randomUUID(),
        number,
        name: text(value.name),
        company: text(value.company),
        owner: isResearch ? '' : text(value.owner, 100),
        engineer: value.engineer ? text(value.engineer, 100) : '',
        website: publicUrl(value.website, true),
        notes: [],
        recordings: [],
        documents: [],
        requirements: [],
        pending: [],
        documentError: '',
        createdAt: new Date().toISOString(),
      };
      next.projects.unshift(project);
      return project.id;
    });
  }

  createResearch(value) {
    const company = text(value?.company);
    return this.create(
      {
        company,
        name: (company + ' · 企业调研').slice(0, 200),
        number: 'RESEARCH-' + randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase(),
        website: value.website,
      },
      true,
    );
  }

  remove(id) {
    if (!UUID.test(id)) {
      throw new Error('项目编号无效。');
    }
    return this.commit(id, (project, next) => {
      next.projects = next.projects.filter((item) => item.id !== project.id);
      if (next.binding?.projectId === project.id) {
        next.binding = null;
      }
    });
  }

  saveResearch(id, result) {
    this.commit(id, (project) => {
      if (!Array.isArray(result.sources) || !result.sources.length || result.sources.length > 30) {
        throw new Error('调研缺少有效来源，旧结果已保留。');
      }
      project.background = {
        summary: text(result.summary, 16000),
        sources: result.sources.map((source) => ({
          title: text(source.title),
          url: publicUrl(source.url),
        })),
        retrievedAt: new Date().toISOString(),
        company: project.company,
        website: project.website || '',
      };
      project.research = { status: PROJECT_PHASES.DONE, error: '' };
      publishResearchDocument(project);
    });
  }

  setWebsite(id, value) {
    const website = publicUrl(value, true);
    this.commit(id, (project) => {
      project.website = website;
    });
  }

  bind(value) {
    if (value?.guidance !== undefined && typeof value.guidance !== 'boolean') {
      throw new Error('沟通提示选项无效。');
    }
    if (value !== null && (!UUID.test(value?.projectId) || !KINDS.includes(value.kind))) {
      throw new Error('请选择项目和有效的资料类型。');
    }
    if (value) {
      const project = this.get(value.projectId);
      if (value.guidance && !project.documents.at(-1)?.content) {
        throw new Error('请先填写并保存项目参考文档，再启用沟通提示。');
      }
    }
    this.commit(null, (_project, next) => {
      next.binding = value
        ? { projectId: value.projectId, kind: value.kind, guidance: value.guidance === true }
        : null;
    });
  }

  addRecording(id, recording) {
    return this.commit(id, (project) => {
      const existing = project.recordings.find((item) => item.id === recording.id);
      if (existing) {
        return existing.id;
      }
      project.recordings.push({
        ...recording,
        status: PROJECT_PHASES.QUEUED,
        completed: 0,
        total: 0,
        error: '',
      });
      return recording.id;
    });
  }

  progress(id, recordingId, update) {
    if (update.status !== undefined && !Object.values(PROJECT_PHASES).includes(update.status)) {
      throw new Error('无效的录音处理状态。');
    }
    this.commit(id, (project) => {
      const recording = project.recordings.find((item) => item.id === recordingId);
      if (!recording) {
        throw new Error('录音记录已不可用。');
      }
      Object.assign(recording, update);
    });
  }

  addNote(id, value) {
    return this.commit(id, (project) => {
      if (
        value.recordingId &&
        project.notes.some(
          (note) => note.recordingId === value.recordingId && note.start === value.start,
        )
      ) {
        return;
      }
      if (!KINDS.includes(value.kind)) {
        throw new Error('资料类型无效。');
      }
      project.notes.push({
        ...value,
        text: text(value.text, 12000),
        id: randomUUID(),
        at: new Date().toISOString(),
      });
    });
  }

  saveDocument(id, draft, expectedVersion) {
    return this.commit(id, (project) => {
      if ((project.documents.at(-1)?.version || 0) !== expectedVersion) {
        throw new Error('文档已更新，请刷新后再保存，当前版本已保留。');
      }
      const noteIds = [...new Set(draft.noteIds || [])];
      if (noteIds.some((noteId) => !project.notes.some((note) => note.id === noteId))) {
        throw new Error('文档引用的沟通记录无效。');
      }
      const evidence = (draft.evidence || []).map((source) => {
        const note = project.notes.find((item) => item.id === source.noteId);
        if (!source.quote || !note?.text.includes(source.quote)) {
          throw new Error('文档原话依据不匹配，旧版本已保留。');
        }
        if (source.kind !== undefined && source.kind !== note.kind) {
          throw new Error('文档原话来源类型不匹配，旧版本已保留。');
        }
        return {
          noteId: note.id,
          quote: source.quote,
          ...(source.kind ? { kind: note.kind } : {}),
        };
      });
      project.documents.push({
        version: expectedVersion + 1,
        title: text(draft.title),
        content: text(draft.content, 50000),
        summary: text(draft.summary, 2000),
        noteIds,
        evidence,
        origin: draft.origin === 'manual' ? 'manual' : 'ai',
        at: new Date().toISOString(),
      });
      project.documentError = '';
    });
  }
}

module.exports = { ProjectStore, UUID, KINDS };
