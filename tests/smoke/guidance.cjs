'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { suggestHint } = require('../../desktop/presales/guidance-context.cjs');

const DOCUMENT = '项目方案尚未确认业务量的峰值口径，需要在客户交流中进一步核对。';
const HINT = '可以确认一下业务量的峰值统计口径，以及对应的统计周期吗？';

function services() {
  return {
    minimumGapMs: 0,
    configuration: () => ({ asrKey: 'synthetic', cloud: {} }),
    connect(report) {
      let closed = false;
      return {
        ready: Promise.resolve(),
        push(bytes) {
          assert(bytes.byteLength > 0);
          if (!closed) {
            report({ final: '客户希望确认仓库业务量的峰值口径。', partial: '' });
          }
        },
        finish: async () => {
          closed = true;
          return '';
        },
        cancel: () => {
          closed = true;
        },
      };
    },
    suggest: (context, conversation, cloud, signal) =>
      suggestHint(context, conversation, cloud, signal, async () => ({
        hint: HINT,
        quote: DOCUMENT,
      })),
  };
}

async function check({ session, presales, guidance, waitFor }) {
  const float = session.floating.webContents;
  await float.executeJavaScript('window.floatDesktop.openProjects()');
  const page = session.projects.webContents;
  const created = await page.executeJavaScript(`window.floatDesktop.createProject({
    number:'GUIDE-1',name:'文档沟通辅助',company:'合成测试客户',owner:'测试'})`);
  assert.equal(created.ok, true);
  const projectId = created.id;
  const saved = await page.executeJavaScript(`window.floatDesktop.saveProjectDocument({
    projectId:${JSON.stringify(projectId)},title:'通话前的参考方案',content:${JSON.stringify(DOCUMENT)},version:0})`);
  assert.equal(saved.ok, true);
  await page.executeJavaScript(`(async () => {
    const deadline = Date.now() + 5000;
    while (document.getElementById('guidanceEnabled').disabled) {
      if (Date.now() > deadline) throw new Error('Guidance option did not enable after saving document');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    document.getElementById('kind').value = 'customer';
    document.getElementById('guidanceEnabled').checked = true;
    document.getElementById('bind').click();
  })()`);
  await waitFor(
    () => presales.store.read().binding?.guidance === true,
    'guidance option persisted',
  );
  await float.executeJavaScript(
    `document.getElementById('toggleCapture').dispatchEvent(new MouseEvent('click',{bubbles:true})); void 0`,
  );
  await waitFor(() => session.snapshot.phase === 'recording', 'guided synthetic capture');
  await waitFor(() => guidance.snapshot.hint === HINT, 'document grounded hint');
  assert.equal(guidance.snapshot.documentVersion, 1);
  assert.equal(guidance.snapshot.quote, DOCUMENT);
  const cue = session.guidance.webContents;
  assert.equal(session.guidance.isFocusable(), false);
  const rendered = await cue.executeJavaScript(`document.getElementById('hint').textContent`);
  assert.equal(rendered, HINT);
  assert.equal((await float.executeJavaScript('window.floatDesktop.guidanceState()')).ok, false);
  await float.executeJavaScript(
    `document.getElementById('openSettings').dispatchEvent(new MouseEvent('click',{bubbles:true})); void 0`,
  );
  await waitFor(() => session.snapshot.phase === 'paused', 'guided pause');
  assert.equal(guidance.snapshot.status, 'paused');
  await float.executeJavaScript(
    `document.getElementById('closeFloat').dispatchEvent(new MouseEvent('click',{bubbles:true})); void 0`,
  );
  await waitFor(() => session.snapshot.phase === 'recording', 'guided resume');
  const output = path.join(__dirname, '../../desktop/.diagnostics');
  fs.mkdirSync(output, { recursive: true });
  await cue.executeJavaScript(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );
  fs.writeFileSync(path.join(output, 'guidance-smoke.png'), (await cue.capturePage()).toPNG());
  guidance.fail(guidance.segment);
  assert.equal(session.snapshot.phase, 'recording');
  assert.equal(guidance.snapshot.status, 'unavailable');
  assert.equal(await float.executeJavaScript('state.recorder.state'), 'recording');
  await float.executeJavaScript(
    `document.getElementById('toggleCapture').dispatchEvent(new MouseEvent('click',{bubbles:true})); void 0`,
  );
  await waitFor(() => session.snapshot.phase === 'idle', 'guided recording saved');
  assert.equal(guidance.segment, null);
  assert.equal(guidance.snapshot.status, 'ended');
  assert.equal(presales.store.get(projectId).documents[0].content, DOCUMENT);
  await page.executeJavaScript('window.floatDesktop.selectProject(null)');
  console.log(
    'GUIDANCE_SMOKE_OK: opt-in UI, shared synthetic capture, document quotation, passive window, pause/resume, ASR outage preserves recording, saved audio; ASR/model mocked.',
  );
}

module.exports = { services, check };
