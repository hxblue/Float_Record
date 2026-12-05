'use strict';

const api = window.floatDesktop;
const view = window.PresalesView;
const $ = (id) => document.getElementById(id);
const projectNotice = new window.ProjectNotice($('notice'));
let state = { projects: [], busy: [], binding: null };
let selected = null;
let creating = false;
let researching = false;
let editingVersion = null;
let version = 'latest';
let refreshPending = false;
let refreshAgain = false;

const project = () => state.projects.find((item) => item.id === selected);
const draft = () =>
  version === 'latest'
    ? project()?.documents.at(-1)
    : project()?.documents.find((item) => item.version === Number(version));
const serviceSettings = new window.ServiceSettingsView(api, refresh, notice);
const researchView = new window.ResearchView({
  api,
  notice,
  refresh,
  openSettings: (message) => serviceSettings.open(message),
  selected: () => selected,
  showProject: select,
});
const deletion = new window.ProjectDeletion({
  api,
  current: project,
  refresh,
  notice,
  removed: (id) => {
    if (selected === id) {
      selected = null;
      editingVersion = null;
      version = 'latest';
    }
  },
});

function notice(message = '', options) {
  projectNotice.show(message, options);
}

async function action(method, value) {
  try {
    const result = await api[method](value);
    if (!result.ok) {
      throw new Error(result.error);
    }
    notice();
    return result;
  } catch (error) {
    notice(error.message || '操作未完成，请重试。');
    return null;
  }
}

async function refresh() {
  if (refreshPending) {
    refreshAgain = true;
    return;
  }
  refreshPending = true;
  try {
    const result = await api.projectLibrary();
    if (!result.ok) {
      throw new Error(result.error);
    }
    state = result;
    if (!state.projects.some((item) => item.id === selected)) {
      selected = state.binding?.projectId || state.projects[0]?.id;
      editingVersion = null;
      version = 'latest';
      $('kind').value = state.binding?.kind || 'unknown';
      $('guidanceEnabled').checked = state.binding?.guidance === true;
    }
    render();
  } catch (error) {
    notice(error.message || '无法读取项目，请刷新重试。');
  } finally {
    refreshPending = false;
    if (refreshAgain) {
      refreshAgain = false;
      refresh();
    }
  }
}

function select(id) {
  if (editingVersion !== null && !window.confirm('文档修改尚未保存，是否放弃修改并切换项目？')) {
    return;
  }
  selected = id;
  creating = false;
  researching = false;
  editingVersion = null;
  version = 'latest';
  $('kind').value = state.binding?.projectId === id ? state.binding.kind : 'unknown';
  $('guidanceEnabled').checked = state.binding?.projectId === id && state.binding.guidance === true;
  render();
}

function renderList() {
  $('projectList').replaceChildren();
  for (const item of state.projects) {
    const row = view.element('button', undefined, 'project-row');
    row.setAttribute('aria-pressed', String(item.id === selected));
    row.append(view.element('small', item.number), view.element('strong', item.name));
    row.addEventListener('click', () => select(item.id));
    $('projectList').append(row);
  }
  const active = state.projects.find((item) => item.id === state.binding?.projectId);
  $('bindingStatus').textContent = active ? `后续录音关联：${active.name}` : '后续录音未关联项目';
  $('serviceStatus').textContent =
    (state.researchConfigured ? '企业调研服务已配置。' : '请在“服务配置”填写百炼 Key。') +
    (state.configured
      ? '录音和文档处理服务已配置。'
      : '录音和文档处理服务未配置完整；录音仍会保留。');
  $('createForm').hidden = !creating;
  const showResearch = researching || (!creating && !state.projects.length);
  $('companyResearchForm').hidden = !showResearch;
  $('project').hidden = creating || showResearch || !project();
  $('empty').hidden = creating || showResearch || !!project();
}

function render() {
  renderList();
  deletion.render(state);
  if (state.warning) {
    notice(state.warning);
  }
  const current = project();
  if (!current || creating) {
    return;
  }
  const busy = state.busy.includes(selected);
  $('projectNumber').textContent = current.number;
  $('projectName').textContent = current.name;
  $('projectCompany').textContent =
    `${current.company} · 销售 ${current.owner || '未填写'} · 售前 ${current.engineer || '未填写'}`;
  researchView.render(current, state);
  $('bind').disabled = $('unbind').disabled = state.recording || !!state.warning;
  $('guidanceEnabled').disabled = state.recording || !!state.warning || !current.documents.length;
  const enabled = state.binding?.projectId === selected && state.binding.guidance;
  $('toggleGuidance').disabled = state.recording || !!state.warning || !current.documents.length;
  $('toggleGuidance').textContent = enabled ? '关闭通话提示' : '开启通话提示';
  const reference = current.documents.at(-1);
  $('guidanceReference').textContent = reference
    ? `下次通话参考：${reference.title} · V${reference.version}；录音开始时固定版本。`
    : '完成会前调研会自动生成参考文档，也可填写已有方案。';
  $('bind').textContent = state.binding?.projectId === selected ? '更新关联与类型' : '关联后续录音';
  for (const id of ['updateDocument', 'editDocument']) {
    $(id).disabled = busy || !!state.warning;
  }
  $('cancelJob').disabled = !busy;
  window.DocumentReader.feedback(current, busy);
  $('updateDocument').disabled ||= !!state.warning;
  $('documentForm').hidden = editingVersion === null;
  $('documentView').hidden = $('evidence').hidden = editingVersion !== null;
  view.recordings(current, $('recordings'), busy, {
    retry: (recordingId) =>
      action('retryProjectRecording', { projectId: selected, recordingId }).then(refresh),
    open: (recordingId) => action('openProjectRecording', { projectId: selected, recordingId }),
  });
  view.notes(current, $('notes'));
  renderVersions(current);
  view.renderGuidance(state.guidance, selected, state.binding);
}

function renderVersions(current) {
  $('version').replaceChildren(new Option('当前版本', 'latest'));
  for (const item of [...current.documents].reverse()) {
    $('version').append(
      new Option(
        `V${item.version} · ${item.origin === 'research' ? '会前调研' : item.origin === 'manual' ? '人工编辑' : 'AI 整理'}`,
        String(item.version),
      ),
    );
  }
  $('version').value = version;
  $('version').disabled = editingVersion !== null;
  $('exportDocument').disabled = !draft();
  const displayed = draft();
  const projectId = current.id;
  view.documentVersion(displayed, $('documentView'), $('evidence'), (index) =>
    action('openResearchSource', { projectId, version: displayed.version, index }),
  );
  $('documentEvidence').hidden = editingVersion !== null || !displayed?.evidence.length;
}

function edit() {
  const latest = project().documents.at(-1);
  editingVersion = latest?.version || 0;
  $('documentTitle').value = latest?.title || project().name + ' 项目文档';
  $('documentContent').value = latest?.content || '';
  render();
}

function installForms() {
  $('createForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const result = await action('createProject', Object.fromEntries(new FormData(event.target)));
    if (result) {
      selected = result.id;
      editingVersion = null;
      version = 'latest';
      creating = false;
      event.target.reset();
      await refresh();
    }
  });
  $('noteForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (
      await action('addProjectNote', {
        projectId: selected,
        kind: $('kind').value,
        text: $('noteText').value,
      })
    ) {
      $('noteText').value = '';
      await refresh();
    }
  });
  $('documentForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (
      await action('saveProjectDocument', {
        projectId: selected,
        version: editingVersion,
        title: $('documentTitle').value,
        content: $('documentContent').value,
      })
    ) {
      editingVersion = null;
      version = 'latest';
      await refresh();
    }
  });
}

async function toggleGuidance() {
  const id = selected;
  const enabled = !(state.binding?.projectId === id && state.binding.guidance);
  if (await action('selectProject', { projectId: id, kind: $('kind').value, guidance: enabled })) {
    if (selected === id) {
      $('guidanceEnabled').checked = enabled;
    }
    await refresh();
  }
}

function install() {
  serviceSettings.install();
  researchView.install();
  deletion.install();
  $('toggleGuidance').addEventListener('click', toggleGuidance);
  $('newResearch').addEventListener('click', () => {
    researching = true;
    creating = false;
    render();
  });
  $('cancelResearchForm').addEventListener('click', () => {
    researching = false;
    render();
  });
  $('close').addEventListener('click', () => api.hideProjects());
  $('refresh').addEventListener('click', refresh);
  $('newProject').addEventListener('click', () => {
    researching = false;
    creating = true;
    render();
  });
  $('cancelCreate').addEventListener('click', () => {
    creating = false;
    render();
  });
  $('bind').addEventListener('click', () =>
    action('selectProject', {
      projectId: selected,
      kind: $('kind').value,
      guidance: $('guidanceEnabled').checked,
    }).then(refresh),
  );
  $('unbind').addEventListener('click', () => action('selectProject', null).then(refresh));
  $('import').addEventListener('click', () =>
    action('importProjectRecording', { projectId: selected, kind: $('kind').value }).then(refresh),
  );
  $('cancelJob').addEventListener('click', () =>
    action('cancelProjectJob', { projectId: selected }).then(refresh),
  );
  $('updateDocument').addEventListener('click', () =>
    action('updateProjectDocument', { projectId: selected }).then(refresh),
  );
  $('exportDocument').addEventListener('click', () =>
    action('exportProjectDocument', { projectId: selected, version: draft()?.version }),
  );
  $('editDocument').addEventListener('click', edit);
  $('cancelEdit').addEventListener('click', () => {
    editingVersion = null;
    render();
  });
  $('version').addEventListener('change', () => {
    version = $('version').value;
    render();
  });
  installForms();
  const unsubscribe = api.onProjectsChanged(refresh);
  const stopGuidance = api.onGuidance((value) => {
    state.guidance = value;
    view.renderGuidance(value, selected, state.binding);
  });
  window.addEventListener('beforeunload', unsubscribe, { once: true });
  window.addEventListener('beforeunload', stopGuidance, { once: true });
  window.addEventListener('beforeunload', projectNotice.dispose, { once: true });
  refresh();
}
install();
