'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

const { originalPath } = require('../../desktop/presales/archive.cjs');

async function pageWait(run, expression) {
  await run(`(async () => {
    const until = Date.now() + 5000;
    while (!(${expression})) {
      if (Date.now() > until) throw new Error('Project deletion UI timed out');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  })()`);
}

async function checkSuccessNotice(run, win, captureCheck) {
  await pageWait(
    run,
    "!document.getElementById('notice').hidden && document.getElementById('notice').textContent.includes('项目已删除')",
  );
  await captureCheck(win, 'project-delete-success');
  await pageWait(
    run,
    "document.getElementById('notice').hidden && !document.getElementById('notice').textContent",
  );
  await captureCheck(win, 'project-delete-success-cleared');
}

async function check({ session, presales, waitFor, captureCheck }) {
  const page = session.projects.webContents;
  const run = (code) => page.executeJavaScript(code);
  const original = presales.store.read().projects[0];
  const audio = originalPath(presales.store.directory, original.id, original.recordings[0]);
  const audioBytes = fs.readFileSync(audio);
  const disposable = presales.store.create({
    number: 'DELETE-SMOKE',
    name: '待删除合成项目',
    company: '合成客户',
    owner: '测试',
  });
  presales.notify();
  await pageWait(
    run,
    "Array.from(document.querySelectorAll('#projectList button')).some(row => row.textContent.includes('DELETE-SMOKE'))",
  );
  await run(
    `Array.from(document.querySelectorAll('#projectList button')).find(row => row.textContent.includes('DELETE-SMOKE')).click(); void 0`,
  );
  await pageWait(run, "document.getElementById('projectNumber').textContent === 'DELETE-SMOKE'");
  await run("document.getElementById('bind').click(); void 0");
  await waitFor(
    () => presales.store.read().binding?.projectId === disposable,
    'bind deletion target',
  );
  await run("document.getElementById('deleteProject').click(); void 0");
  await pageWait(run, "document.getElementById('deleteProjectDialog').open");
  assert.match(
    await run("document.getElementById('deleteProjectIdentity').textContent"),
    /DELETE-SMOKE.*待删除合成项目/,
  );
  await captureCheck(session.projects, 'project-delete-confirmation');
  await run("document.getElementById('cancelDeleteProject').click(); void 0");
  await pageWait(
    run,
    "!document.getElementById('deleteProjectDialog').open && !document.getElementById('deleteProject').disabled",
  );
  assert.equal(presales.store.read().projects.length, 2);
  assert.equal(presales.store.read().binding.projectId, disposable);
  await run(
    "document.getElementById('deleteProject').click(); document.getElementById('confirmDeleteProject').click(); void 0",
  );
  await waitFor(() => presales.store.read().projects.length === 1, 'delete bound project');
  assert.equal(presales.store.read().binding, null);
  await pageWait(
    run,
    "document.getElementById('projectNumber').textContent === 'SMOKE-1' && !document.getElementById('project').hidden && !document.getElementById('deleteProject').disabled",
  );
  await checkSuccessNotice(run, session.projects, captureCheck);
  await run(
    "document.getElementById('deleteProject').click(); document.getElementById('confirmDeleteProject').click(); void 0",
  );
  await waitFor(() => presales.store.read().projects.length === 0, 'delete last project');
  await pageWait(
    run,
    "!document.getElementById('companyResearchForm').hidden && document.getElementById('project').hidden",
  );
  assert.deepEqual(fs.readFileSync(audio), audioBytes);
  await captureCheck(session.projects, 'project-delete-empty');
  console.log(
    'PROJECT_DELETE_SMOKE_OK: explicit confirmation, cancel, bound-project deletion, fallback selection, success notice expiry, empty library and retained audio; synthetic projects only.',
  );
}

module.exports = { check };
