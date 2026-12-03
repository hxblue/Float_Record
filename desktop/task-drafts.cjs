'use strict';

const fs = require('node:fs');
const path = require('node:path');

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_BODY = 250000;

function readJson(file, empty) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return empty;
    }
    throw error;
  }
}

function validDraft(draft) {
  return (
    draft &&
    typeof draft.id === 'string' &&
    UUID.test(draft.id) &&
    typeof draft.body === 'string' &&
    draft.body.length <= MAX_BODY &&
    (draft.title === undefined ||
      (typeof draft.title === 'string' &&
        draft.title.length <= 100 &&
        !/[\r\n]/.test(draft.title))) &&
    typeof draft.cwd === 'string' &&
    (!draft.cwd || path.isAbsolute(draft.cwd)) &&
    draft.cwd.length <= 32000 &&
    (draft.target === null ||
      (draft.cwd &&
        (draft.target?.kind === 'new' ||
          (draft.target?.kind === 'existing' &&
            typeof draft.target.id === 'string' &&
            UUID.test(draft.target.id) &&
            typeof draft.target.title === 'string' &&
            draft.target.title.length <= 500))))
  );
}

function readLegacy(file) {
  const source = readJson(file, { drafts: {}, last: null });
  const drafts = Object.entries(source.drafts).map(([id, entry]) => {
    const draft = { id, body: entry.body, time: entry.time, cwd: '', target: null };
    if (!validDraft(draft)) {
      throw new Error('原型草稿格式无法读取');
    }
    return draft;
  });
  return { drafts, last: source.last };
}

// One Electron main owns the local file. A legacy draft is overlaid by ID on first edit.
class TaskDrafts {
  constructor(directory, legacy) {
    this.file = path.join(directory, 'task-drafts.json');
    this.legacy = legacy;
  }

  local() {
    const state = readJson(this.file, { schema: 1, drafts: [] });
    if (
      state?.schema !== 1 ||
      !Array.isArray(state.drafts) ||
      !state.drafts.every(validDraft) ||
      (state.deletedDraftIds !== undefined &&
        !(
          Array.isArray(state.deletedDraftIds) && state.deletedDraftIds.every((id) => UUID.test(id))
        ))
    ) {
      throw new Error('任务草稿文件格式异常，请检查 task-drafts.json');
    }
    return state;
  }

  library() {
    let original = { drafts: [], last: null };
    let warning = '';
    try {
      original = readLegacy(this.legacy);
    } catch (error) {
      warning = '原型旧稿读取失败：' + error.message;
    }
    const records = new Map(original.drafts.map((draft) => [draft.id, draft]));
    const state = this.local();
    for (const draft of state.drafts) {
      records.set(draft.id, draft);
    }
    for (const id of state.deletedDraftIds || []) {
      records.delete(id);
    }
    return {
      drafts: [...records.values()].sort((a, b) => b.time - a.time),
      last: original.last,
      warning,
    };
  }

  appendSpeech(id, captureId, text) {
    const base = this.library().drafts.find((entry) => entry.id === id) || {
      id,
      body: '',
      cwd: '',
      target: null,
    };
    if (base.voiceRevision === captureId) {
      return base;
    }
    const separator = base.body && !base.body.endsWith('\n') ? '\n' : '';
    return this.save({ ...base, body: base.body + separator + text }, captureId);
  }

  save(value, nextRevision = value.voiceRevision) {
    if (!validDraft(value)) {
      throw new Error('正文或任务目标格式无效');
    }
    const { id, body, cwd, target } = value;
    const draft = { id, body, cwd, target, time: Date.now() };
    if (value.title?.trim()) {
      draft.title = value.title.trim();
    }
    if (nextRevision) {
      draft.voiceRevision = nextRevision;
    }
    const state = this.local();
    if (state.deletedDraftIds?.includes(id)) {
      throw Object.assign(new Error('这份草稿已删除'), { code: 'DRAFT_DELETED' });
    }
    const index = state.drafts.findIndex((entry) => entry.id === id);
    if (state.drafts[index]?.voiceRevision !== value.voiceRevision) {
      const error = new Error('草稿刚收到口述定稿，正在同步');
      error.code = 'VOICE_REVISION';
      throw error;
    }
    if (index < 0) {
      state.drafts.push(draft);
    } else {
      state.drafts[index] = draft;
    }
    this.writeState(state);
    return draft;
  }

  remove(id) {
    if (!UUID.test(id)) {
      throw new Error('草稿编号无效');
    }
    const state = this.local();
    state.deletedDraftIds ||= [];
    if (!state.deletedDraftIds.includes(id)) {
      state.drafts = state.drafts.filter((draft) => draft.id !== id);
      state.deletedDraftIds.push(id);
      this.writeState(state);
    }
  }

  saveActivity(last) {
    this.writeState({ ...this.local(), last });
  }

  writeState(state) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = this.file + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(state), { encoding: 'utf8', flush: true });
    fs.renameSync(temporary, this.file);
  }
}

module.exports = { TaskDrafts, UUID, validDraft };
