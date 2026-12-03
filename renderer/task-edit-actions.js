'use strict';

window.TaskEditActions = class TaskEditActions {
  constructor({
    ui,
    api,
    current,
    removed,
    speaking,
    changed,
    paint,
    flush,
    unsaved,
    warn,
    clear,
  }) {
    Object.assign(this, {
      api,
      current,
      removed,
      speaking,
      changed,
      paint,
      flush,
      unsaved,
      warn,
      clear,
    });
    this.previous = new Map();
    this.organizing = null;
    this.publishing = null;
    this.deleting = null;
    ui('deleteDraft').onclick = () => this.remove();
    ui('renameDraft').onclick = () => {
      ui('renameForm').hidden = false;
      ui('draftName').value = this.current().title || '';
      ui('draftName').focus();
      ui('draftName').select();
    };
    ui('cancelRename').onclick = () => {
      ui('renameForm').hidden = true;
      ui('renameDraft').focus();
    };
    ui('renameForm').onsubmit = (event) => {
      event.preventDefault();
      const draft = this.current();
      draft.title = ui('draftName').value.trim();
      this.changed(draft);
      this.flush();
      ui('cancelRename').click();
    };
    ui('organize').onclick = () => this.organize();
    ui('undoOrganize').onclick = () => {
      const draft = this.current();
      const version = this.previous.get(draft.id);
      if (version?.after === draft.body && !this.speaking(draft.id)) {
        draft.body = version.before;
        this.previous.delete(draft.id);
        this.changed(draft);
      }
    };
    ui('publish').onclick = () => this.publish();
  }
  async remove() {
    const draft = this.current();
    this.deleting = draft.id;
    this.paint();
    this.clear();
    try {
      const title = draft.title || draft.body.trim().split('\n', 1)[0].slice(0, 100) || '空白草稿';
      const result = await this.api.deleteTask({ id: draft.id, title });
      if (!result.ok) {
        throw new Error(result.error);
      }
      if (!result.canceled) {
        this.previous.delete(draft.id);
        this.removed(draft);
      }
    } catch (error) {
      this.warn(error.message);
    } finally {
      this.deleting = null;
      this.paint();
    }
  }
  async organize() {
    const draft = this.current();
    const body = draft.body;
    this.clear();
    this.organizing = draft.id;
    this.paint();
    try {
      const result = await this.api.organizeTask({ body });
      if (!result.ok) {
        throw new Error(result.error);
      }
      if (draft.body !== body || this.speaking(draft.id)) {
        throw new Error('整理期间收到了新的编辑，已保留最新草稿。');
      }
      if (body !== result.body) {
        this.previous.set(draft.id, { before: body, after: result.body });
      }
      draft.body = result.body;
      this.changed(draft);
      await this.flush();
    } catch (error) {
      this.warn(error.message);
    } finally {
      this.organizing = null;
      this.paint();
    }
  }
  async publish() {
    const draft = { ...this.current() };
    this.clear();
    this.publishing = draft.id;
    this.paint();
    try {
      await this.flush();
      if (this.unsaved(draft.id)) {
        throw new Error('请先保存最新草稿');
      }
      const result = await this.api.publishTask(draft);
      if (!result.ok) {
        throw new Error(result.error);
      }
    } catch (error) {
      this.warn(error.message);
    } finally {
      this.publishing = null;
      this.paint();
    }
  }
};
