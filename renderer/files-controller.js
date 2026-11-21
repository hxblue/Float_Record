'use strict';

// Dependencies are injected by app.js; methods stay bound for DOM/media callbacks.
window.FloatRecord.FilesController = class FilesController {
  constructor({ $, desktop, notify, publishDesktopState, resetPlayer, selectedRecords, state }) {
    this.$ = $;
    this.desktop = desktop;
    this.notify = notify;
    this.publishDesktopState = publishDesktopState;
    this.resetPlayer = resetPlayer;
    this.selectedRecords = selectedRecords;
    this.state = state;
  }

  updateSelection = () => {
    const ids = new Set(this.state.records.map((record) => record.id));
    for (const id of this.selectedRecords) {
      if (!ids.has(id)) {
        this.selectedRecords.delete(id);
      }
    }
    this.$('selectionCount').textContent =
      `已选 ${this.selectedRecords.size} / ${this.state.records.length}`;
    this.$('downloadSelected').disabled = this.$('clearFiles').disabled =
      !this.selectedRecords.size;
    document.querySelectorAll('input[data-record-id]').forEach((input) => {
      input.checked = this.selectedRecords.has(input.dataset.recordId);
      input.closest('.record-item').classList.toggle('is-selected', input.checked);
    });
  };

  renderFiles = () => {
    this.publishDesktopState();
    this.$('fileCount').textContent = String(this.state.records.length);
    const list = this.$('recordList');
    list.replaceChildren();
    if (!this.state.records.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.innerHTML = '<span aria-hidden="true">◌</span>还没有录音文件';
      list.append(empty);
    }
    this.state.records.forEach((record) => {
      const row = document.createElement('article');
      row.className = 'record-item';
      const label = document.createElement('label');
      label.className = 'record-select';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.dataset.recordId = record.id;
      check.setAttribute('aria-label', `选择 ${record.name}`);
      const name = document.createElement('strong');
      name.className = 'record-name';
      name.textContent = record.name;
      label.append(check, name);
      const meta = document.createElement('div');
      meta.className = 'record-meta';
      const size =
        record.blob.size < 1048576
          ? `${Math.max(1, Math.round(record.blob.size / 1024))} KB`
          : `${(record.blob.size / 1048576).toFixed(1)} MB`;
      meta.textContent = `${record.source} · ${record.duration} · ${size}`;
      const actions = document.createElement('div');
      actions.className = 'record-actions';
      [
        ['play', '试听'],
        ['download', '下载'],
        ['delete', '删除'],
      ].forEach(([action, text]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.action = action;
        button.dataset.id = record.id;
        button.textContent = text;
        button.setAttribute('aria-label', `${text} ${record.name}`);
        actions.append(button);
      });
      row.append(label, meta, actions);
      list.append(row);
    });
    this.updateSelection();
  };

  removeRecords = (ids) => {
    const remove = new Set(ids);
    this.state.records = this.state.records.filter((record) => {
      if (!remove.has(record.id)) {
        return true;
      }
      if (this.$('audioPlayer').getAttribute('src') === record.url) {
        this.resetPlayer();
      }
      URL.revokeObjectURL(record.url);
      this.selectedRecords.delete(record.id);
      return false;
    });
    this.renderFiles();
  };

  downloadRecords = async (ids) => {
    const records = this.state.records.filter((record) => ids.includes(record.id));
    if (this.desktop?.role === 'settings') {
      this.desktop.fileAction({ action: 'download', ids });
      return;
    }
    if (this.desktop) {
      try {
        const fallback = [];
        for (const record of records) {
          if (!record.cached) {
            fallback.push({
              id: record.id,
              name: record.name,
              bytes: await record.blob.arrayBuffer(),
            });
          }
        }
        const result = await this.desktop.downloadRecords({
          ids: records.map((record) => record.id),
          fallback,
        });
        this.notify(result.ok ? `已下载 ${result.count} 个文件。` : `下载失败：${result.error}`);
      } catch {
        this.notify('下载失败，请检查下载目录。');
      }
      return;
    }
    records.forEach((record) => {
      const link = document.createElement('a');
      link.href = record.url;
      link.download = record.name;
      document.body.append(link);
      link.click();
      link.remove();
    });
    if (records.length > 1) {
      this.notify('已请求批量下载；如被浏览器拦截，请允许此页面下载多个文件。');
    }
  };

  deleteRecords = (ids) => {
    if (this.desktop) {
      this.desktop.fileAction({ action: 'delete', ids });
      return;
    }
    this.removeRecords(ids);
  };

  install = () => {
    this.$('recordList').addEventListener('change', (event) => {
      if (!event.target.dataset.recordId) {
        return;
      }
      const id = event.target.dataset.recordId;
      if (event.target.checked) {
        this.selectedRecords.add(id);
      } else {
        this.selectedRecords.delete(id);
      }
      this.updateSelection();
    });
    this.$('recordList').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-action]');
      if (!button) {
        return;
      }
      const record = this.state.records.find((item) => item.id === button.dataset.id);
      if (!record) {
        return;
      }
      if (button.dataset.action === 'play') {
        const player = this.$('audioPlayer');
        player.src = record.url;
        player.hidden = false;
        player.play().catch(() => this.notify('无法试听此录音，请下载后打开。'));
      } else if (button.dataset.action === 'download') {
        this.downloadRecords([record.id]);
      } else if (button.dataset.action === 'delete') {
        this.deleteRecords([record.id]);
      }
    });
    this.$('selectAll').addEventListener('click', () => {
      this.state.records.forEach((record) => this.selectedRecords.add(record.id));
      this.updateSelection();
    });
    this.$('invertSelection').addEventListener('click', () => {
      this.state.records.forEach((record) => {
        if (this.selectedRecords.has(record.id)) {
          this.selectedRecords.delete(record.id);
        } else {
          this.selectedRecords.add(record.id);
        }
      });
      this.updateSelection();
    });
    this.$('clearSelection').addEventListener('click', () => {
      this.selectedRecords.clear();
      this.updateSelection();
    });
    this.$('clearFiles').addEventListener('click', () =>
      this.deleteRecords([...this.selectedRecords]),
    );
    this.$('downloadSelected').addEventListener('click', () =>
      this.downloadRecords([...this.selectedRecords]),
    );
  };
};
