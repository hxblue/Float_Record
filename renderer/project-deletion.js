'use strict';

window.ProjectDeletion = class ProjectDeletion {
  constructor({ api, current, refresh, notice, removed }) {
    Object.assign(this, { api, current, refresh, notice, removed });
    this.target = null;
    this.deleting = false;
    this.state = { projects: [], busy: [] };
  }

  $(id) {
    return document.getElementById(id);
  }

  blocked(id) {
    return (
      !id ||
      this.state.recording ||
      !!this.state.warning ||
      this.state.busy.includes(id) ||
      !this.state.projects.some((project) => project.id === id)
    );
  }

  render(state) {
    this.state = state;
    this.$('deleteProject').disabled =
      this.deleting || !!this.target || this.blocked(this.current()?.id);
    this.$('confirmDeleteProject').disabled = this.deleting || this.blocked(this.target?.id);
    this.$('cancelDeleteProject').disabled = this.deleting;
    this.$('confirmDeleteProject').textContent = this.deleting ? '正在删除…' : '删除项目';
    this.$('deleteProject').title = state.recording
      ? '请先结束当前录音'
      : state.busy.includes(this.current()?.id)
        ? '请等待项目处理完成，或先停止处理'
        : '删除所选项目档案';
    if (this.target && !this.deleting && this.blocked(this.target.id)) {
      this.$('deleteProjectError').textContent =
        '项目正在使用或已不可用，请取消并在录音及处理结束后重试。';
    }
  }

  open = () => {
    const project = this.current();
    if (this.deleting || this.target || this.blocked(project?.id)) {
      return;
    }
    // Freeze the confirmed identity: refreshes must never retarget an open dialog.
    this.target = { id: project.id, number: project.number, name: project.name };
    this.$('deleteProjectIdentity').textContent = `${project.number} · ${project.name}`;
    this.$('deleteProjectCounts').textContent =
      `包含 ${project.notes.length} 条沟通记录、${project.documents.length} 个文档版本。`;
    this.$('deleteProjectError').textContent = '';
    this.render(this.state);
    this.$('deleteProjectDialog').showModal();
    this.$('cancelDeleteProject').focus();
  };

  confirm = async () => {
    if (this.deleting || this.blocked(this.target?.id)) {
      return;
    }
    const id = this.target.id;
    this.deleting = true;
    this.$('deleteProjectError').textContent = '';
    this.render(this.state);
    try {
      const result = await this.api.deleteProject({ projectId: id });
      if (!result.ok) {
        throw new Error(result.error || '项目删除失败，请重试。');
      }
      this.$('deleteProjectDialog').close();
      this.removed(id);
      await this.refresh();
      this.notice('项目已删除，录音文件和已导出文件保留。', { durationMs: 3000 });
    } catch (error) {
      this.$('deleteProjectError').textContent = error.message || '项目删除失败，请重试。';
    } finally {
      this.deleting = false;
      this.render(this.state);
    }
  };

  install() {
    const dialog = this.$('deleteProjectDialog');
    this.$('deleteProject').addEventListener('click', this.open);
    this.$('confirmDeleteProject').addEventListener('click', this.confirm);
    this.$('cancelDeleteProject').addEventListener('click', () => {
      if (!this.deleting) {
        dialog.close();
      }
    });
    dialog.addEventListener('cancel', (event) => {
      if (this.deleting) {
        event.preventDefault();
      }
    });
    dialog.addEventListener('close', () => {
      this.target = null;
      this.render(this.state);
    });
  }
};
