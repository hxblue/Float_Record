'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function capture(page, name) {
  await page.executeJavaScript(`document.getElementById('projectDocument').scrollIntoView({block:'start'});
    new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
  const output = path.join(__dirname, '../../desktop/.diagnostics');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, name + '.png'), (await page.capturePage()).toPNG());
}

async function checkLayout(page, tone) {
  const layout = await page.executeJavaScript(`(() => {
    const panel=document.getElementById('projectDocument');
    const feedback=document.getElementById('documentError');
    const reader=document.getElementById('documentView');
    return {tone:feedback.dataset.tone,visible:!feedback.hidden,
      feedbackBottom:feedback.getBoundingClientRect().bottom,readerTop:reader.getBoundingClientRect().top,
      overflow:panel.scrollWidth>panel.clientWidth+1,
      hasTitle:!!reader.querySelector('.document-reader-head h3'),
      hasHeading:!!reader.querySelector('.document-text h4'),
      disabled:document.getElementById('updateDocument').disabled};
  })()`);
  assert.equal(layout.tone, tone);
  assert.equal(layout.visible, true);
  assert(layout.readerTop - layout.feedbackBottom >= 12, 'feedback overlaps document title');
  assert.equal(layout.overflow, false);
  assert.equal(layout.hasTitle, true);
  assert.equal(layout.hasHeading, true);
  assert.equal(layout.disabled, true);
}

async function check({ session, presales, projectId }) {
  const page = session.projects.webContents;
  const original = presales.store.get(projectId).documentError;
  const bounds = session.projects.getBounds();
  try {
    presales.store.commit(projectId, (project) => {
      project.documentError = '请先添加沟通记录；记录超过整理容量时请拆分项目，旧文档已保留。';
    });
    await page.executeJavaScript('refresh()');
    await capture(page, 'document-reader-smoke');
    await checkLayout(page, 'neutral');
    presales.store.commit(projectId, (project) => {
      project.documentError = '模拟网络异常，旧文档已保留，请稍后重试。';
    });
    await page.executeJavaScript('refresh()');
    await capture(page, 'document-reader-warning-smoke');
    await checkLayout(page, 'warning');
    session.projects.setBounds({ ...bounds, width: 680 });
    await capture(page, 'document-reader-narrow-smoke');
    await checkLayout(page, 'warning');
    console.log(
      'DOCUMENT_READER_SMOKE_OK: neutral pre-call state, disabled empty update, visible real warning, separate document title, readable markup and 680px layout; no network.',
    );
  } finally {
    session.projects.setBounds(bounds);
    presales.store.commit(projectId, (project) => {
      project.documentError = original;
    });
  }
}

module.exports = { check };
