'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function workspaceProjects(
  home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
) {
  let state;
  try {
    state = JSON.parse(await fs.readFile(path.join(home, '.codex-global-state.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw new Error('读取 Codex 工作区失败，请刷新或浏览文件夹。', { cause: error });
  }
  const projects = state['local-projects'] || {};
  const items = [];
  function add(cwd, name) {
    if (typeof cwd === 'string' && path.isAbsolute(cwd)) {
      items.push({
        cwd,
        name: (typeof name === 'string' && name.trim()) || path.basename(cwd) || cwd,
      });
    }
  }
  for (const id of new Set([...(state['project-order'] || []), ...Object.keys(projects)])) {
    for (const cwd of projects[id]?.rootPaths || []) {
      add(cwd, projects[id].name);
    }
  }
  for (const cwd of state['electron-saved-workspace-roots'] || []) {
    add(cwd);
  }
  return items;
}
module.exports = { workspaceProjects };
