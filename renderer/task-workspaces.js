'use strict';
window.TaskWorkspaces = class TaskWorkspaces {
  constructor(target) {
    this.target = target;
    const ui = target.ui;
    this.projects = [];
    this.loaded = false;
    this.error = '';
    ui('workspace').onclick = () => {
      if (ui('workspaces').hidden) {
        target.searchMode(false);
        ui('workspaces').hidden = false;
        ui('workspace').setAttribute('aria-expanded', 'true');
        ui('workspaceSearch').value = '';
        ui('workspaceSearch').focus();
        this.refresh();
        this.draw();
      } else {
        this.close();
      }
    };
    ui('refreshWorkspaces').onclick = () => this.refresh(true);
    ui('workspaceSearch').oninput = () => this.draw();
    ui('browseWorkspace').onclick = () => {
      this.close();
      return target.folder();
    };
  }
  close() {
    this.target.ui('workspaces').hidden = true;
    this.target.ui('workspace').setAttribute('aria-expanded', 'false');
  }
  name(cwd) {
    return cwd.split(/[\\/]/).filter(Boolean).pop() || cwd;
  }
  currentLabel() {
    const { ui, current } = this.target;
    const cwd = current().cwd;
    const key = this.target.workspaceKey(cwd);
    const project = this.projects.find((item) => this.target.workspaceKey(item.cwd) === key);
    ui('workspaceName').textContent = project?.name || this.name(cwd) || '选择工作区…';
    ui('workspace').title = cwd;
  }
  refresh(force = false) {
    if (this.loading || (this.loaded && !force)) {
      return this.loading;
    }
    const { api, ui } = this.target;
    this.error = '';
    ui('refreshWorkspaces').disabled = true;
    this.loading = api
      .taskWorkspace({ list: true })
      .then((result) => {
        if (!result.ok) {
          throw new Error(result.error);
        }
        this.projects = result.items;
        this.loaded = true;
        this.currentLabel();
      })
      .catch((error) => {
        this.error = error.message;
      })
      .finally(() => {
        this.loading = null;
        ui('refreshWorkspaces').disabled = false;
        this.draw();
      });
    this.draw();
    return this.loading;
  }
  draw() {
    const { ui, paths } = this.target;
    if (ui('workspaces').hidden) {
      return;
    }
    const term = ui('workspaceSearch').value.trim().toLowerCase();
    const seen = new Set();
    const all = [...this.projects, ...Array.from(paths, (cwd) => ({ cwd, name: this.name(cwd) }))];
    const rows = [];
    for (const { cwd, name } of all) {
      const key = this.target.workspaceKey(cwd);
      if (seen.has(key) || !(name + ' ' + cwd).toLowerCase().includes(term)) {
        continue;
      }
      seen.add(key);
      const row = document.createElement('button');
      row.className = 'record';
      row.setAttribute(
        'aria-pressed',
        String(key === this.target.workspaceKey(this.target.current().cwd)),
      );
      const label = document.createElement('strong');
      const detail = document.createElement('small');
      label.textContent = name;
      detail.textContent = cwd;
      row.append(label, detail);
      row.onclick = () => {
        this.close();
        this.target.chooseWorkspace(cwd);
        ui('workspace').focus();
      };
      rows.push(row);
    }
    ui('workspaceRows').replaceChildren(...rows);
    ui('workspaceStatus').textContent =
      this.error || (this.loading ? '正在读取工作区…' : rows.length ? '' : '没有匹配的工作区');
  }
};
