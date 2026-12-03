'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { app, dialog, screen } = require('electron');

const { CHANNELS } = require('../shared/contracts.js');
const { constrain } = require('./geometry.cjs');
const { TaskDrafts, UUID, validDraft } = require('./task-drafts.cjs');
const { TaskActions } = require('./task-actions.cjs');
const { findThreads, loadThreadIndex, workspaceKey } = require('./task-threads.cjs');

const { workspaceProjects } = require('./workspace-projects.cjs');
const { reviewTask } = require('./task-review.cjs');

const ENTRY = path.join(__dirname, '..', 'renderer', 'task-panel.html');

class TaskPanel {
  constructor({ session, transport, smokeTest }) {
    this.session = session;
    this.transport = transport;
    this.smokeTest = smokeTest;
    this.workspaces = new Set();
    this.verified = new Map();
    this.actions = new TaskActions(
      () => this.store(),
      (last) => this.notify({ kind: 'task-activity', last }),
    );
    this.opened = false;
    this.selection = null;
    this.speech = null;
  }

  notify(value) {
    this.transport.send(this.session.tasks, CHANNELS.command, value);
  }

  focusTask = (id) => {
    if (id !== null && !UUID.test(id)) {
      throw new Error('草稿编号无效');
    }
    this.selection = this.opened ? id : null;
  };

  hide = () => {
    this.opened = false;
    this.selection = null;
    this.session.tasks.hide();
  };

  beginSpeech(id) {
    if (UUID.test(id)) {
      this.speech = { captureId: id, id: (this.opened && this.selection) || id, text: '' };
      this.previewSpeech('');
    }
  }

  previewSpeech(text) {
    if (this.speech) {
      this.speech.text = text;
      this.notify({ kind: 'draft-speech', speech: this.speech });
    }
  }

  endSpeech() {
    if (this.speech) {
      this.speech = null;
      this.notify({ kind: 'draft-speech', speech: null });
    }
  }

  commitSpeech(captureId, text) {
    if (this.speech?.captureId !== captureId) {
      throw new Error('口述已结束');
    }
    const draft = this.store().appendSpeech(this.speech.id, captureId, text);
    this.endSpeech();
    this.notify({ kind: 'dictated-draft', draft, text });
  }

  organizeTask = (value) => this.actions.organize(value);

  deleteTask = async ({ id, title }) => {
    if (!UUID.test(id) || typeof title !== 'string' || title.length > 100) {
      throw new Error('草稿编号或标题无效');
    }
    const checkSpeech = () => {
      if (this.speech?.id === id) {
        throw new Error('请先结束这份草稿的口述，再删除草稿');
      }
    };
    checkSpeech();
    const confirmed = await reviewTask(
      this.session.tasks,
      { kind: 'delete', title },
      this.smokeTest,
    );
    if (!confirmed) {
      return { canceled: true };
    }
    checkSpeech();
    this.store().remove(id);
    if (this.selection === id) {
      this.selection = null;
    }
    return { canceled: false };
  };

  publishTask = (value) =>
    this.actions.publish(value, async (draft) => {
      const confirmed = await reviewTask(
        this.session.tasks,
        {
          kind: 'publish',
          title: draft.title || '',
          body: draft.body,
          cwd: draft.cwd,
          target: draft.target,
        },
        this.smokeTest,
      );
      if (confirmed && this.speech?.id === draft.id) {
        throw new Error('请结束当前草稿的口述后再发布');
      }
      return confirmed;
    });

  store() {
    const root = this.session.smokeFiles || app.getPath('userData');
    const legacy = path.join(
      this.session.smokeFiles || app.getPath('appData'),
      'HJ Voice Agent',
      'drafts.json',
    );
    return new TaskDrafts(root, legacy);
  }

  // Only the isolated task page can read drafts and session metadata.
  handle = (operation) => async (event, value) => {
    const contents = this.session.tasks?.webContents;
    if (
      !contents ||
      event.sender !== contents ||
      event.senderFrame !== contents.mainFrame ||
      event.senderFrame.url !== pathToFileURL(ENTRY).href
    ) {
      return { ok: false, code: 'ROLE', error: '当前页面无权访问任务面板' };
    }
    try {
      return { ok: true, ...(await operation(value)) };
    } catch (error) {
      return { ok: false, code: error.code || 'TASK_ERROR', error: error.message };
    }
  };

  remember = (item) => {
    if (item.cwd) {
      this.workspaces.add(workspaceKey(item.cwd));
      if (item.target?.kind === 'existing') {
        this.verified.set(item.target.id, { cwd: item.cwd, title: item.target.title });
      }
    }
  };

  library = () => {
    const library = this.store().library();
    library.drafts.forEach(this.remember);
    return { ...library, last: this.actions.latest() || library.last, speech: this.speech };
  };

  directory = async (value) => {
    if (value?.list === true) {
      const items = await workspaceProjects();
      items.forEach((item) => this.remember(item));
      return { items };
    }
    const result = await dialog.showOpenDialog(this.session.tasks, {
      properties: ['openDirectory'],
      title: '选择 Codex 工作区',
      buttonLabel: '使用此工作区',
      defaultPath:
        typeof value?.cwd === 'string' && this.workspaces.has(workspaceKey(value.cwd))
          ? value.cwd
          : app.getPath('documents'),
    });
    const cwd = result.canceled ? '' : result.filePaths[0];
    if (cwd) {
      this.workspaces.add(workspaceKey(cwd));
    }
    return { cwd };
  };

  threads = async (value) => {
    if (typeof value?.cwd !== 'string' || !this.workspaces.has(workspaceKey(value.cwd))) {
      throw new Error('请先选择工作区');
    }
    const result =
      value.index === true ? await loadThreadIndex(value.cwd) : await findThreads(value);
    for (const item of result.items) {
      this.verified.set(item.id, item);
    }
    return result;
  };

  save = (value) => {
    if (!validDraft(value) || (value.cwd && !this.workspaces.has(workspaceKey(value.cwd)))) {
      throw new Error('草稿无效，请核对工作区');
    }
    let target = value.target ? { kind: 'new' } : null;
    if (value.target?.kind === 'existing') {
      const match = this.verified.get(value.target.id);
      if (!match || workspaceKey(match.cwd) !== workspaceKey(value.cwd)) {
        throw new Error('请在当前工作区重新选择会话');
      }
      target = { kind: 'existing', id: value.target.id, title: match.title };
    }
    return { draft: this.store().save({ ...value, target }) };
  };

  open = async (event, tab) => {
    if (!this.transport.trusted(event, 'float') || !['drafts', 'activity'].includes(tab)) {
      return { ok: false, code: 'ROLE', error: '无效的任务面板入口' };
    }
    try {
      if (!this.session.tasks) {
        this.createWindow();
      }
      await this.loading;
      const win = this.session.tasks;
      const resetFocus = !this.opened;
      if (resetFocus) {
        this.selection = null;
      }
      this.opened = true;
      this.notify({ kind: 'task-tab', tab, resetFocus });
      if (!this.smokeTest) {
        win.show();
        win.focus();
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, code: 'WINDOW', error: error.message };
    }
  };

  createWindow() {
    const anchor = this.session.floating.getBounds();
    const area = screen.getDisplayMatching(anchor).workArea;
    const width = Math.min(730, area.width);
    const height = Math.min(640, area.height);
    const bounds = constrain({ x: anchor.x + anchor.width + 8, y: anchor.y, width, height }, area);
    const win = this.transport.baseWindow('tasks', bounds);
    this.session.tasks = win;
    win.on('minimize', () => {
      this.opened = false;
      this.selection = null;
    });
    win.on('restore', () => {
      this.opened = true;
      this.notify({ kind: 'task-focus-reset' });
    });
    win.on('close', (event) => {
      if (!this.session.quitting && this.session.floating) {
        event.preventDefault();
        this.hide();
      }
    });
    win.on('closed', () => {
      this.selection = null;
      this.opened = false;
      this.session.tasks = null;
    });
    this.loading = win.loadFile(ENTRY).catch((error) => {
      win.destroy();
      throw error;
    });
  }
}

module.exports = { TaskPanel };
