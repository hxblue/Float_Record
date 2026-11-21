'use strict';

window.TaskTarget = class TaskTarget {
  constructor({ ui, api, current, changed, warn }) {
    Object.assign(this, { ui, api, current, changed, warn });
    this.generation = 0;
    this.cursor = null;
    this.paths = new Set();
    this.indices = new Map();
    ui('workspace').onchange = () => {
      const value = ui('workspace').value;
      if (value === '@browse') {
        this.workspaces();
        this.folder();
      } else if (value) {
        this.chooseWorkspace(value);
      }
    };
    ui('existing').onclick = () => {
      const open = ui('finder').hidden;
      this.searchMode(open);
      if (open) {
        ui('search').focus();
        this.lookup();
      }
    };
    ui('fresh').onclick = () => {
      this.current().target = { kind: 'new' };
      this.reset();
      this.changed();
    };
    ui('searchForm').onsubmit = (event) => {
      event.preventDefault();
      this.lookup();
    };
    ui('search').oninput = () => this.lookup(false, false);
    ui('more').onclick = () => this.lookup(true);
    ui('refreshThreads').onclick = () => {
      const key = this.workspaceKey(this.current().cwd);
      if (this.indices.get(key)?.items) {
        this.indices.delete(key);
      }
      return this.lookup();
    };
  }

  clearResults() {
    this.generation++;
    this.cursor = null;
    this.ui('results').replaceChildren();
    this.ui('more').hidden = true;
    this.ui('searchStatus').textContent = '';
  }

  searchMode(open) {
    this.clearResults();
    this.ui('finder').hidden = !open;
    this.ui('existing').setAttribute('aria-expanded', String(open));
  }

  workspaces() {
    const cwd = this.current().cwd;
    if (cwd) {
      this.paths.add(cwd);
    }
    const make = (value, label) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      option.title = value;
      option.selected = value === cwd;
      option.disabled = !value;
      return option;
    };
    const label = (path) => path.split(/[\\/]/).filter(Boolean).pop() || path;
    const paths = [...this.paths];
    this.ui('workspace').replaceChildren(
      make('', '选择工作区…'),
      ...paths.map((path) =>
        make(
          path,
          paths.some((other) => other !== path && label(other) === label(path))
            ? path
            : label(path),
        ),
      ),
      make('@browse', '浏览文件夹…'),
    );
    this.ui('workspace').title = cwd;
  }

  chooseWorkspace(cwd) {
    const draft = this.current();
    if (cwd === draft.cwd) {
      return;
    }
    draft.cwd = cwd;
    draft.target = null;
    this.reset();
    this.changed();
  }

  reset() {
    const { cwd, target } = this.current();
    const ui = this.ui;
    this.searchMode(false);
    ui('search').value = '';
    ui('sessionChoice').disabled = !cwd;
    this.workspaces();
    ui('workspacePath').textContent = cwd || '尚未选择';
    ui('targetName').textContent =
      target?.title || (target?.kind === 'new' ? '发送时新建会话' : '尚未选择会话');
    ui('targetName').title = ui('targetName').textContent;
    if (cwd) {
      // A failed prefetch is retried when the user opens the picker.
      this.index(cwd).ready.catch(() => {});
    }
  }

  async folder() {
    const draft = this.current();
    try {
      const result = await this.api.taskWorkspace();
      if (!result.ok) {
        throw new Error(result.error);
      }
      if (this.current() !== draft || !result.cwd || draft.cwd === result.cwd) {
        return;
      }
      this.chooseWorkspace(result.cwd);
    } catch (error) {
      this.warn(error.message);
    }
  }

  candidate(item) {
    const button = document.createElement('button');
    button.className = 'record';
    button.title = item.title + '\n' + item.id;
    button.setAttribute('aria-pressed', String(this.current().target?.id === item.id));
    const title = document.createElement('strong');
    title.textContent = item.title;
    const meta = document.createElement('small');
    const time = new Date(item.updatedAt * 1000).toLocaleString('zh-CN', { hour12: false });
    meta.textContent = time + ' · …' + item.id.slice(-8);
    button.append(title, meta);
    button.onclick = () => {
      this.current().target = { kind: 'existing', id: item.id, title: item.title };
      this.reset();
      this.changed();
      this.ui('existing').focus();
    };
    return button;
  }

  workspaceKey(cwd) {
    return cwd
      .replaceAll('/', '\\')
      .replace(/^\\\\\?\\(?=[a-z]:)/i, '')
      .replace(/\\+$/, '')
      .toLowerCase();
  }

  index(cwd) {
    const key = this.workspaceKey(cwd);
    let entry = this.indices.get(key);
    if (!entry) {
      entry = { items: null, reads: new Map() };
      this.indices.set(key, entry);
      entry.ready = this.api
        .taskThreads({ cwd, index: true })
        .then((result) => {
          if (!result.ok) {
            throw new Error(result.error);
          }
          entry.items = result.items;
        })
        .catch((error) => {
          this.indices.delete(key);
          throw error;
        });
    }
    return entry;
  }

  async readId(entry, cwd, id) {
    if (!entry.reads.has(id)) {
      const request = this.api
        .taskThreads({ cwd, query: id })
        .then((result) => {
          if (!result.ok) {
            throw new Error(result.error);
          }
          entry.items = [...result.items, ...entry.items];
          return result.items;
        })
        .finally(() => entry.reads.delete(id));
      entry.reads.set(id, request);
    }
    return entry.reads.get(id);
  }

  async lookup(append = false, verifyId = true) {
    const ui = this.ui;
    const start = append ? this.cursor : 0;
    if (!append) {
      this.clearResults();
    }
    const ticket = ++this.generation;
    ui('more').hidden = true;
    const cwd = this.current().cwd;
    const query = ui('search').value.trim().toLowerCase();
    try {
      const entry = this.index(cwd);
      if (!entry.items) {
        ui('searchStatus').textContent = '正在读取工作区会话…';
        await entry.ready;
      }
      if (ticket !== this.generation) {
        return;
      }
      const exactId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(query);
      let matches = entry.items.filter((item) =>
        exactId ? item.id === query : item.title.toLowerCase().includes(query),
      );
      if (exactId && !matches.length && verifyId) {
        ui('searchStatus').textContent = '正在核对会话 ID…';
        matches = await this.readId(entry, cwd, query);
        if (ticket !== this.generation) {
          return;
        }
      }
      const end = start + 30;
      ui('results').append(...matches.slice(start, end).map((item) => this.candidate(item)));
      this.cursor = end < matches.length ? end : null;
      ui('more').hidden = this.cursor === null;
      ui('searchStatus').textContent = ui('results').children.length
        ? ''
        : '本工作区没有匹配的会话';
    } catch (error) {
      if (ticket === this.generation) {
        ui('searchStatus').textContent = error.message;
        ui('more').hidden = !start;
      }
    }
  }
};
