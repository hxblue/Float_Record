'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { app, dialog, screen, shell } = require('electron');

const { CHANNELS, PROJECT_PHASES } = require('../shared/contracts.js');
const { documentLinks } = require('../shared/document-links.js');
const { constrain } = require('./geometry.cjs');
const { EXTENSIONS, originalPath } = require('./presales/archive.cjs');
const { ProjectJobs } = require('./presales/jobs.cjs');
const { publicUrl, researchMarkdown } = require('./presales/research.cjs');
const { ProjectStore, UUID } = require('./presales/store.cjs');
const { serviceStore } = require('./service-settings.cjs');

const ENTRY = path.join(__dirname, '..', 'renderer', 'presales.html');

class PresalesPanel {
  constructor({ session, transport, smokeTest, services }) {
    Object.assign(this, { session, transport, smokeTest, services });
    this.captureBinding = null;
  }

  initialize() {
    this.store = new ProjectStore(path.join(app.getPath('userData'), 'presales'));
    this.jobs = new ProjectJobs(this.store, this.notify, this.services);
  }

  trusted = (event) => {
    const win = this.session.projects;
    return (
      !!win &&
      event.sender === win.webContents &&
      event.senderFrame === event.sender.mainFrame &&
      event.senderFrame.url === pathToFileURL(ENTRY).href
    );
  };

  notify = () => {
    this.transport.send(this.session.projects, CHANNELS.projectsChanged, {});
  };

  capture(purpose) {
    this.captureBinding = purpose === 'recording' ? this.store.read().binding : null;
  }

  handle = (run) => async (event, value) => {
    if (!this.trusted(event)) {
      return { ok: false, code: 'ROLE', error: '仅售前项目窗口可执行此操作。' };
    }
    try {
      const result = await run(value);
      if (run !== this.library && run !== this.hide && run !== this.readServices) {
        this.notify();
      }
      return { ok: true, ...result };
    } catch (error) {
      return {
        ok: false,
        code: error.code === 'RESEARCH_CONFIG' ? 'RESEARCH_CONFIG' : 'PROJECT',
        error: error.message,
      };
    }
  };

  library = () => {
    let configured = false;
    let researchConfigured = false;
    try {
      configured = Boolean(this.jobs.services.configuration().asrKey);
    } catch {
      // An incomplete organizer is reported as unavailable without exposing credentials.
    }
    try {
      researchConfigured = Boolean(this.jobs.services.researchKey?.());
    } catch {
      // Show availability only; no key or raw environment detail is exposed to the page.
    }
    return {
      ...this.store.read(),
      warning: this.store.warning,
      busy: [...this.jobs.running.keys()],
      recording: this.session.snapshot.phase !== 'idle',
      configured,
      researchConfigured,
      guidance: this.readGuidance?.(),
    };
  };

  create = (value) => ({ id: this.store.create(value) });

  remove = (value) => {
    const id = value?.projectId;
    this.available(id);
    if (this.session.snapshot.phase !== 'idle') {
      throw new Error('请先结束当前录音，再删除项目。');
    }
    const terminal = [PROJECT_PHASES.DONE, PROJECT_PHASES.FAILED, PROJECT_PHASES.CANCELLED];
    if (
      [...this.jobs.pendingArchives.keys()].some((key) => key.startsWith(id + ':')) ||
      this.store.get(id).recordings.some((recording) => !terminal.includes(recording.status))
    ) {
      throw new Error('项目录音正在归档或等待处理，请完成或停止后再删除。');
    }
    try {
      this.store.remove(id);
    } catch (error) {
      throw new Error('项目删除失败，原档案和录音已保留，请检查磁盘后重试。', { cause: error });
    }
  };

  readServices = () => ({ settings: serviceStore().summary() });
  saveServices = async (value) => ({ settings: await serviceStore().save(value) });

  openServices = async (event) => {
    if (!['float', 'settings'].some((role) => this.transport.trusted(event, role))) {
      return { ok: false, error: '无效的服务配置入口。' };
    }
    const result = await this.open(event);
    if (result.ok) {
      this.transport.send(this.session.projects, CHANNELS.showServiceSettings, {});
    }
    return result;
  };

  startResearch = (value) => {
    this.requireResearchConfig();
    const id = this.store.createResearch(value);
    this.jobs.research(id);
    return { id };
  };

  research = (value) => {
    this.available(value?.projectId);
    this.requireResearchConfig();
    if (value.website !== undefined) {
      this.store.setWebsite(value.projectId, value.website);
    }
    this.jobs.research(value.projectId);
  };

  requireResearchConfig() {
    if (!this.jobs.services.researchKey()) {
      const error = new Error(
        '请在“服务配置”中填写并保存百炼 API Key，然后重新点击调研。原有档案和结果已保留。',
      );
      error.code = 'RESEARCH_CONFIG';
      throw error;
    }
  }

  researchDraft = (value) => ({ content: researchMarkdown(this.store.get(value?.projectId)) });

  researchSource = async (value) => {
    if (!Number.isInteger(value?.index) || value.index < 0) {
      throw new Error('请选择有效的公开来源。');
    }
    const project = this.store.get(value.projectId);
    let source;
    if (value.version !== undefined) {
      if (!Number.isInteger(value.version) || value.version < 1) {
        throw new Error('请选择有效的文档版本。');
      }
      const document = project.documents.find((item) => item.version === value.version);
      source = documentLinks(document?.content)[value.index];
    } else {
      source = project.background?.sources[value.index];
    }
    if (!source) {
      throw new Error('来源已不可用，请刷新后重试。');
    }
    await shell.openExternal(publicUrl(source.url));
  };

  select = (value) => {
    if (this.session.snapshot.phase !== 'idle') {
      throw new Error('请先结束当前录音，再更改项目关联。');
    }
    this.store.bind(value);
  };

  retry = (value) => this.jobs.retry(value?.projectId, value?.recordingId);
  cancel = (value) => this.jobs.cancel(value?.projectId);

  save = (value) => {
    this.available(value?.projectId);
    this.store.saveDocument(
      value.projectId,
      { title: value.title, content: value.content, summary: '人工编辑项目文档', origin: 'manual' },
      value.version,
    );
  };

  note = (value) => {
    this.available(value?.projectId);
    this.store.addNote(value.projectId, {
      text: value.text,
      kind: value.kind,
      speaker: '手工补充（角色待核对）',
    });
  };

  update = (value) => {
    this.available(value?.projectId);
    this.jobs.launch(value.projectId, (signal) =>
      this.jobs.update(value.projectId, signal, undefined, true),
    );
  };

  available(projectId) {
    if (!UUID.test(projectId)) {
      throw new Error('项目编号无效。');
    }
    this.store.get(projectId);
    if (this.jobs.running.has(projectId)) {
      throw new Error('资料正在处理，请完成或停止后再修改。');
    }
  }

  importRecording = async (value) => {
    this.store.get(value?.projectId);
    const result = await dialog.showOpenDialog(this.session.projects, {
      title: '导入沟通录音',
      properties: ['openFile'],
      filters: [{ name: '录音', extensions: EXTENSIONS.map((extension) => extension.slice(1)) }],
    });
    if (!result.canceled && result.filePaths[0]) {
      await this.jobs.archive({
        projectId: value.projectId,
        kind: value.kind,
        sourcePath: result.filePaths[0],
      });
      this.jobs.pump(value.projectId);
    }
    return { canceled: result.canceled };
  };

  exportDocument = async (value) => {
    const project = this.store.get(value?.projectId);
    const document = project.documents.find((item) => item.version === value.version);
    if (!document) {
      throw new Error('请选择已有文档版本。');
    }
    const result = await dialog.showSaveDialog(this.session.projects, {
      defaultPath: `${project.number}-V${document.version}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (!result.canceled && result.filePath) {
      await fs.writeFile(result.filePath, '# ' + document.title + '\n\n' + document.content + '\n');
    }
    return { canceled: result.canceled };
  };

  openRecording = async (value) => {
    const recording = this.store
      .get(value?.projectId)
      .recordings.find((item) => item.id === value.recordingId);
    if (!recording) {
      throw new Error('录音记录已不可用。');
    }
    const error = await shell.openPath(
      originalPath(this.store.directory, value.projectId, recording),
    );
    if (error) {
      throw new Error('无法打开录音，请检查默认播放器；项目原录音仍保留在档案中。');
    }
  };

  hide = () => this.session.projects?.hide();

  open = async (event) => {
    if (!this.transport.trusted(event, 'float') && !this.transport.trusted(event, 'settings')) {
      return { ok: false, code: 'ROLE', error: '无效的售前项目入口。' };
    }
    try {
      if (!this.session.projects) {
        this.createWindow();
      }
      await this.loading;
      if (!this.smokeTest) {
        this.session.projects.show();
        this.session.projects.focus();
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, code: 'WINDOW', error: error.message };
    }
  };

  createWindow() {
    const anchor = this.session.floating.getBounds();
    const area = screen.getDisplayMatching(anchor).workArea;
    const bounds = constrain(
      {
        x: anchor.x,
        y: anchor.y,
        width: Math.min(1000, area.width),
        height: Math.min(760, area.height),
      },
      area,
    );
    const win = this.transport.baseWindow('projects', bounds);
    this.session.projects = win;
    win.on('close', (event) => {
      if (!this.session.quitting && this.session.floating) {
        event.preventDefault();
        win.hide();
      }
    });
    win.on('closed', () => {
      this.session.projects = null;
    });
    this.loading = win.loadFile(ENTRY).catch((error) => {
      win.destroy();
      throw error;
    });
  }
}

module.exports = { PresalesPanel };
