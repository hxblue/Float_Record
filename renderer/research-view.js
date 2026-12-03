'use strict';

window.ResearchView = class ResearchView {
  constructor({ api, notice, refresh, selected, showProject, openDraft, openSettings }) {
    Object.assign(this, { api, notice, refresh, selected, showProject, openDraft, openSettings });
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

  render(project, state, editing) {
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
    this.$('useResearchDraft').disabled = !project.background || busy || editing;
    this.$('researchStatus').textContent =
      project.research?.error || (active ? '正在检索企业公开资料' : '');
    const host = this.$('researchBackground');
    host.replaceChildren();
    const element = window.PresalesView.element;
    if (!project.background) {
      host.append(element('p', '用公司名称和可选官网查询企业背景，结果会附公开来源。', 'hint'));
      return;
    }
    host.append(
      element('p', project.background.summary, 'research-summary'),
      element(
        'small',
        `公开资料草稿 · ${this.dates.format(new Date(project.background.retrievedAt))} · 请核实企业主体与最新情况`,
      ),
    );
    const sources = element('ol');
    for (const [index, source] of project.background.sources.entries()) {
      const row = element('li');
      const button = element('button', source.title);
      button.addEventListener('click', () =>
        this.call('openResearchSource', { projectId: project.id, index }),
      );
      row.append(button, element('small', source.url));
      sources.append(row);
    }
    host.append(sources);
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
    this.$('useResearchDraft').addEventListener('click', async () => {
      const id = this.selected();
      const result = await this.call('researchDraft', { projectId: id });
      if (result && this.selected() === id) {
        this.openDraft(result.content);
      }
    });
  }
};
