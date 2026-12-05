'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { reviseDocument } = require('../../desktop/presales/document.cjs');

function services() {
  return {
    configuration: () => ({ asrKey: 'synthetic-only', cloud: {} }),
    prepare: async (_directory, source, signal) => {
      signal.throwIfAborted();
      assert(fs.statSync(source).size > 0);
      return [{ filename: source, start: 0, end: 1 }];
    },
    transcribe: async () => '内部讨论：保留录音，并持续更新项目文档。',
    revise: (project, cloud, signal) =>
      reviseDocument(project, cloud, signal, async () => ({
        title: '合成测试项目',
        content: '保留录音，并持续更新项目文档。',
        summary: '补充合成会议记录',
        evidence: [{ ref: 'R1', sentence: 1 }],
      })),
  };
}

async function checkActiveProjectEntry(session, presales, waitFor) {
  const floating = session.floating.webContents;
  const page = session.projects.webContents;
  const projectId = presales.store.read().binding.projectId;
  const windowId = session.projects.id;
  for (const phase of ['recording', 'paused']) {
    if (phase === 'paused') {
      await floating.executeJavaScript(
        "document.getElementById('openSettings').dispatchEvent(new MouseEvent('click')); void 0",
      );
      await waitFor(() => session.snapshot.phase === 'paused', 'pause before project entry');
    }
    await page.executeJavaScript('window.floatDesktop.hideProjects()');
    await floating.executeJavaScript(
      `document.getElementById('openProjects').dispatchEvent(new KeyboardEvent('keydown', {key:'Enter'})); void 0`,
    );
    assert.equal(session.projects.id, windowId);
    assert.equal(session.snapshot.phase, phase);
    assert.equal(presales.store.read().binding.projectId, projectId);
  }
}

async function check({ session, presales, store, waitFor }) {
  const floating = session.floating.webContents;
  await floating.executeJavaScript(
    "document.getElementById('openProjects').dispatchEvent(new MouseEvent('click')); void 0",
  );
  await waitFor(
    () => session.projects && !session.projects.webContents.isLoading(),
    'project ring',
  );
  const page = session.projects.webContents;
  await page.executeJavaScript(`document.getElementById('newProject').click();
    for (const [key, value] of Object.entries({number:'SMOKE-1',name:'合成项目',company:'测试客户',owner:'测试'})) {
      document.querySelector('#createForm [name="' + key + '"]').value = value;
    }
    document.getElementById('createForm').dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})); void 0`);
  await waitFor(() => presales.store.read().projects.length === 1, 'project create UI');
  await page.executeJavaScript(`(async () => {
    const deadline = Date.now() + 4000;
    while (document.getElementById('project').hidden) {
      if (Date.now() > deadline) throw new Error('Project UI did not render');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  })()`);
  const projectId = presales.store.read().projects[0].id;
  await page.executeJavaScript(
    `document.getElementById('kind').value='internal'; document.getElementById('bind').click(); void 0`,
  );
  await waitFor(() => presales.store.read().binding?.projectId === projectId, 'project binding');
  const before = store.entries.size;
  await floating.executeJavaScript(
    `document.getElementById('toggleCapture').dispatchEvent(new MouseEvent('click',{bubbles:true})); void 0`,
  );
  await waitFor(() => session.snapshot.phase === 'recording', 'project synthetic recording');
  // Capture a nonempty synthetic segment before the pause-path entry check.
  await new Promise((resolve) => {
    setTimeout(resolve, 350);
  });
  await checkActiveProjectEntry(session, presales, waitFor);
  const rejected = await page.executeJavaScript('window.floatDesktop.selectProject(null)');
  assert.equal(rejected.ok, false);
  await floating.executeJavaScript(
    `document.getElementById('toggleCapture').dispatchEvent(new MouseEvent('click',{bubbles:true})); void 0`,
  );
  await waitFor(
    () => presales.store.get(projectId).recordings[0]?.status === 'done',
    'project document job',
  );
  const project = presales.store.get(projectId);
  assert.equal(project.notes.length, 1);
  assert.equal(project.notes[0].kind, 'internal');
  assert.equal(project.documents.length, 1);
  assert.equal(store.entries.size, before + 1);
  const spoofed = await floating.executeJavaScript('window.floatDesktop.projectLibrary()');
  assert.equal(spoofed.ok, false);
  // Test view uses local text nodes; the archive cannot inject active HTML.
  await page.executeJavaScript(`document.getElementById('refresh').click(); void 0`);
  await page.executeJavaScript(`(async () => {
    const deadline = Date.now() + 4000;
    while (!document.querySelector('#recordings .recording') ||
      !document.getElementById('documentView').textContent.includes('持续更新项目文档')) {
      if (Date.now() > deadline) throw new Error('Project results did not render');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  })()`);
  const output = path.join(__dirname, '../../desktop/.diagnostics');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, 'presales-smoke.png'), (await page.capturePage()).toPNG());
  console.log(
    'PRESALES_SMOKE_OK: project ring in idle/recording/paused, shared window, frozen binding, synthetic capture, owned archive, transcript, cited document, sender rejection; cloud and decoding mocked.',
  );
}

module.exports = { services, check };
