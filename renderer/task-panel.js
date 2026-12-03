'use strict';

const ui = (id) => document.getElementById(id);
const api = window.floatDesktop;
const drafts = new Map();
let active;
let hydrated = false;
let warning = '';
let selectedId = null;
let panelTab = null;
let speech = null;
let lastActivity = null;
const pending = new Map();
let timer;
let saving = Promise.resolve();

function blankDraft(cwd = '') {
  return { id: crypto.randomUUID(), body: '', cwd, target: null, time: 0 };
}

function warn(message) {
  ui('warning').textContent = message;
  ui('warning').hidden = !message;
}

function sortedDrafts() {
  return [...drafts.values()].sort((a, b) => b.time - a.time);
}

function drawList() {
  ui('count').textContent = drafts.size;
  const rows = sortedDrafts().map((draft) => {
    const button = document.createElement('button');
    button.className = 'record';
    button.setAttribute('aria-pressed', String(draft === active));
    const title = document.createElement('strong');
    title.textContent = draft.title || draft.body.trim().split('\n')[0] || '空白草稿';
    button.title = title.textContent;
    const time = document.createElement('time');
    time.textContent = draft.time
      ? new Date(draft.time).toLocaleString('zh-CN', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '尚未保存';
    button.append(title, time);
    button.onclick = () => select(draft, true);
    return button;
  });
  ui('draftList').replaceChildren(...rows);
}

function bind(id) {
  selectedId = id;
  api
    .focusTask(id)
    .then((result) => {
      if (!result.ok) {
        warn(result.error);
      }
    })
    .catch((error) => warn(error.message));
}

function paint() {
  if (!active) {
    return;
  }
  const speaking = active.id === speech?.id;
  const body = active.body;
  const suffix =
    speaking && speech.text ? (body && !body.endsWith('\n') ? '\n' : '') + speech.text : '';
  if (ui('body').value !== body + suffix) {
    ui('body').value = body + suffix;
    if (speaking) {
      ui('body').scrollTop = ui('body').scrollHeight;
    }
  }
  ui('body').readOnly = speaking;
  const lastSession =
    active.target?.kind === 'new' &&
    lastActivity?.draftId === active.id &&
    lastActivity.cwd === active.cwd
      ? lastActivity.session
      : '';
  ui('idLabel').textContent = lastSession ? '上次会话' : '会话 ID';
  ui('targetId').textContent = active.target?.id || lastSession || '';
  ui('binding').textContent = speaking
    ? '正在续写本稿'
    : selectedId === active.id
      ? '口述将续写本稿'
      : '口述将新建草稿';
  ui('runState').textContent = speaking
    ? '口述中'
    : actions.organizing === active.id
      ? '整理中'
      : lastActivity?.draftId === active.id
        ? lastActivity.status
        : actions.publishing === active.id
          ? '等待确认'
          : '待编辑';
  ui('renameDraft').disabled = !drafts.has(active.id) || !!actions.deleting || speaking;
  ui('undoOrganize').hidden = speaking || actions.previous.get(active.id)?.after !== body;
  ui('deleteDraft').disabled =
    !drafts.has(active.id) ||
    !!actions.deleting ||
    speaking ||
    actions.organizing === active.id ||
    actions.publishing === active.id;
  ui('organize').disabled =
    !hydrated || !!actions.organizing || actions.deleting === active.id || speaking || !body.trim();
  ui('publish').disabled =
    !hydrated ||
    !!actions.publishing ||
    speaking ||
    actions.organizing === active.id ||
    actions.deleting === active.id ||
    !body.trim() ||
    !active.target ||
    !active.cwd;
}

function select(draft, explicit = false) {
  if (active?.id !== draft.id) {
    ui('renameForm').hidden = true;
  }
  active = draft;
  if (explicit) {
    bind(draft.id);
  }
  paint();
  ui('saved').textContent = pending.has(draft.id) ? '等待保存' : draft.time ? '已保存' : '空白草稿';
  target.reset();
  drawList();
}

function removed(draft) {
  const rows = sortedDrafts();
  const index = rows.findIndex((row) => row.id === draft.id);
  pending.delete(draft.id);
  drafts.delete(draft.id);
  if (active.id === draft.id) {
    if (panelTab !== 'drafts' && selectedId === draft.id) {
      bind(null);
    }
    select(rows[index + 1] || rows[index - 1] || blankDraft(draft.cwd), panelTab === 'drafts');
  } else {
    drawList();
  }
}

function changed(draft = active) {
  draft.time = Date.now();
  drafts.set(draft.id, draft);
  pending.set(draft.id, { ...draft });
  paint();
  if (active.id === draft.id) {
    ui('saved').textContent = '等待保存';
  }
  drawList();
  clearTimeout(timer);
  timer = setTimeout(flush, 350);
}

// Serialize snapshots. A late save cannot mark a newer edit as saved, including after switching drafts.
function flush() {
  clearTimeout(timer);
  if (!pending.size) {
    return saving;
  }
  saving = saving
    .then(async () => {
      for (const [id, draft] of [...pending]) {
        const result = await api.saveTask(draft);
        if (result.code === 'DRAFT_DELETED') {
          pending.delete(id);
          continue;
        }
        if (result.code === 'VOICE_REVISION' && pending.get(id) !== draft) {
          continue;
        }
        if (!result.ok) {
          throw new Error(result.error);
        }
        if (pending.get(id) === draft) {
          pending.delete(id);
          if (active.id === id) {
            ui('saved').textContent = '已保存';
          }
        }
      }
      if (
        ui('saved').textContent === '已保存' &&
        ui('warning').textContent.includes('“保存草稿”')
      ) {
        warn(warning);
      }
    })
    .catch((error) => {
      ui('saved').textContent = '保存失败';
      warn(error.message + '。可点击“保存草稿”重试。');
    });
  return saving;
}

function showTab(tab) {
  const editing = tab !== 'activity';
  panelTab = tab;
  target.workspacePicker.close();
  ui('renameForm').hidden = true;
  ui('draftTools').hidden = !editing;
  target.searchMode(false);
  paint();
  ui('draftPage').hidden = !editing;
  ui('targetFooter').hidden = !editing;
  ui('activityPage').hidden = editing;
  ui('draftTab').setAttribute('aria-pressed', String(editing));
  ui('activityTab').setAttribute('aria-pressed', String(!editing));
  if (editing && hydrated) {
    revealSpeech();
    bind(active.id);
    paint();
  }
}

function activity(last) {
  if (!last) {
    return;
  }
  lastActivity = last;
  paint();
  ui('activityTitle').textContent = [last.title, last.status || '原型最近一次执行']
    .filter(Boolean)
    .join(' · ');
  ui('activityMeta').textContent = [last.draftId ? '' : '原型最近一次记录', last.cwd, last.session]
    .filter(Boolean)
    .join(' · ');
  ui('reply').textContent = last.reply || last.prompt || '';
}

async function load() {
  ui('retryLoad').hidden = true;
  try {
    const result = await api.taskLibrary();
    if (!result.ok) {
      throw new Error(result.error);
    }
    result.drafts.forEach((draft) => {
      drafts.set(draft.id, draft);
      if (draft.cwd) {
        target.paths.add(draft.cwd);
      }
    });
    speech = result.speech;
    hydrated = true;
    select(result.drafts[0] || blankDraft());
    target.workspacePicker.refresh();
    revealSpeech();
    if (panelTab === 'drafts') {
      bind(active.id);
      paint();
    }
    activity(result.last);
    warning = result.warning;
    warn(warning);
  } catch (error) {
    warn('读取草稿失败：' + error.message);
    ui('retryLoad').hidden = false;
  }
  ui('workspace').disabled = !hydrated;
  ui('editor').inert = !hydrated;
  ui('save').disabled = !hydrated;
  ui('addDraft').disabled = !hydrated;
}

const target = new window.TaskTarget({ ui, api, current: () => active, changed, warn });
const actions = new window.TaskEditActions({
  ui,
  api,
  current: () => active,
  removed,
  speaking: (id) => speech?.id === id,
  changed,
  paint,
  flush,
  unsaved: (id) => pending.has(id),
  warn,
  clear: () => warn(warning),
});
ui('editor').inert = true;
ui('save').disabled = true;
ui('addDraft').disabled = true;
ui('draftTab').onclick = () => showTab('drafts');
ui('retryLoad').onclick = load;
ui('activityTab').onclick = () => showTab('activity');
ui('body').oninput = () => {
  if (active.id !== selectedId) {
    bind(active.id);
  }
  active.body = ui('body').value;
  changed();
};
ui('addDraft').onclick = () => {
  select(blankDraft(active.cwd), true);
  changed();
  ui('body').focus();
};
ui('save').onclick = () => {
  changed();
  flush();
};
async function closePanel() {
  await flush();
  if (!pending.size) {
    selectedId = null;
    panelTab = null;
    paint();
    const result = await api.hideTasks();
    if (!result.ok) {
      warn(result.error);
    }
  }
}
ui('closePanel').onclick = closePanel;
window.addEventListener('blur', () => {
  if (pending.size) {
    flush();
  }
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.isComposing) {
    event.preventDefault();
    if (!ui('workspaces').hidden) {
      target.workspacePicker.close();
      ui('workspace').focus();
    } else if (!ui('renameForm').hidden) {
      ui('cancelRename').click();
    } else if (!ui('finder').hidden) {
      target.searchMode(false);
      ui('existing').focus();
    } else {
      closePanel();
    }
  }
});
document.addEventListener('pointerdown', (event) => {
  if (!ui('workspaceChoice').contains(event.target)) {
    target.workspacePicker.close();
  }
  if (!ui('sessionChoice').contains(event.target) && !ui('finder').hidden) {
    target.searchMode(false);
  }
});

function revealSpeech() {
  if (hydrated && speech && speech.id !== active.id && !selectedId && !ui('draftPage').hidden) {
    select(drafts.get(speech.id) || { ...blankDraft(), id: speech.id });
  }
}

api.onCommand((message) => {
  if (message.kind === 'draft-speech') {
    speech = message.speech;
    revealSpeech();
    paint();
  }
  if (message.kind === 'dictated-draft') {
    const { draft, text } = message;
    const local = drafts.get(draft.id);
    if (local && pending.has(draft.id)) {
      local.body += (local.body && !local.body.endsWith('\n') ? '\n' : '') + text;
      local.voiceRevision = draft.voiceRevision;
      pending.set(draft.id, { ...local });
      flush();
    } else if (local) {
      Object.assign(local, draft);
    } else {
      drafts.set(draft.id, draft);
    }
    if (hydrated && (active.id === draft.id || (!active.time && !active.body && !selectedId))) {
      select(local || draft);
    } else {
      paint();
      drawList();
    }
  }
  if (message.kind === 'task-focus-reset') {
    selectedId = null;
    showTab(panelTab || 'drafts');
  }
  if (message.kind === 'task-activity') {
    activity(message.last);
  }
  if (message.kind === 'task-tab') {
    if (message.resetFocus) {
      selectedId = null;
    }
    showTab(message.tab);
  }
});
load();
