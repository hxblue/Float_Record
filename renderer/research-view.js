'use strict';

window.ResearchView = class ResearchView {
  constructor({ api, notice, refresh, selected, showProject, openSettings }) {
    Object.assign(this, {
      api,
      notice,
      refresh,
      selected,
      showProject,
      openSettings,
    });
    this.$ = (id) => document.getElementById(id);
    this.dates = new Intl.DateTimeFormat('zh-CN', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Asia/Shanghai',
    });
  }

  async call(method, payload) {
    try {
      const result = await this.api[method](payload);
      if (!result.ok) {
        if (result.code === 'RESEARCH_CONFIG') {
          await this.openSettings?.(result.error);
        }
        throw new Error(result.error);
      }
      this.notice();
      return result;
    } catch (error) {
      this.notice(error.message || '企业调研操作未完成，请重试。');
      return null;
    }
  }

  render(project, state) {
    const busy = state.busy.includes(project.id);
    const active = project.research?.status === 'preparing' && busy;
    if (this.websiteProject !== project.id) {
      this.websiteProject = project.id;
      this.$('researchWebsite').value = project.website || '';
    }
    this.$('researchWebsite').disabled = busy;
    this.$('researchProject').disabled = busy || !!state.warning;
    this.$('researchProject').textContent = active ? '正在联网调研…' : '按公司名称调研';
    this.$('stopResearch').hidden = !active;
    this.$('researchStatus').textContent =
      project.research?.error ||
      (active
        ? '正在调研，完成后写入项目文档…'
        : project.background
          ? `调研已完成 · ${this.dates.format(new Date(project.background.retrievedAt))} · 请在下方项目文档查看`
          : '尚未生成初始文档，填写公司名称即可开始。');
  }

  install() {
    this.$('companyResearchForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (this.pending) {
        return;
      }
      this.pending = true;
      this.$('startCompanyResearch').disabled = true;
      this.notice();
      try {
        const result = await this.call(
          'startCompanyResearch',
          Object.fromEntries(new FormData(event.target)),
        );
        if (result) {
          this.showProject(result.id);
          event.target.reset();
          await this.refresh();
        }
      } finally {
        this.pending = false;
        this.$('startCompanyResearch').disabled = false;
      }
    });
    this.$('researchProject').addEventListener('click', () =>
      this.call('researchProject', {
        projectId: this.selected(),
        website: this.$('researchWebsite').value,
      }).then(this.refresh),
    );
    this.$('stopResearch').addEventListener('click', () =>
      this.call('cancelProjectJob', { projectId: this.selected() }).then(this.refresh),
    );
  }
};
