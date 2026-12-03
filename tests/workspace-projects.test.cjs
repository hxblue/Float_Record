'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { workspaceProjects } = require('../desktop/workspace-projects.cjs');
test('desktop projects retain display names and multiple roots and accept older roots', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'float-projects-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  assert.deepEqual(await workspaceProjects(dir), []);
  const file = path.join(dir, '.codex-global-state.json');
  const second = path.join(dir, 'secondary');
  await fs.writeFile(
    file,
    JSON.stringify({
      'local-projects': { a: { name: '项目', rootPaths: [dir, second, 'relative'] } },
      'project-order': ['a'],
      'electron-saved-workspace-roots': [path.dirname(dir)],
    }),
  );
  const items = await workspaceProjects(dir);
  assert.deepEqual(
    items.map((x) => x.cwd),
    [dir, second, path.dirname(dir)],
  );
  assert.equal(items[1].name, '项目');
  await fs.writeFile(file, '{');
  await assert.rejects(workspaceProjects(dir), /刷新/);
});
