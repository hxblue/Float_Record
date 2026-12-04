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

async function researchReference(page, presales, waitFor) {
  presales.jobs.services.researchKey = () => 'synthetic';
  presales.jobs.services.research = async () => ({
    summary: DOCUMENT,
    sources: [{ title: '合成测试来源', url: 'https://company.example/about' }],
  });
  await page.executeJavaScript(`document.getElementById('newResearch').click();
    document.querySelector('#companyResearchForm [name="company"]').value='合成测试客户';
    document.getElementById('companyResearchForm').requestSubmit(); void 0`);
  await waitFor(
    () => presales.store.read().projects[0]?.research?.status === 'done',
    'pre-call research produces reference',
  );
  const projectId = presales.store.read().projects[0].id;
  assert.equal(presales.store.get(projectId).documents[0].origin, 'research');
  return projectId;
}

async function checkPostCall(presales, projectId, waitFor) {
  await waitFor(
    () => presales.store.get(projectId).recordings[0]?.status === 'done',
    'post-call document includes research',
  );
  const project = presales.store.get(projectId);
  assert.equal(project.documents[0].origin, 'research');
  const latest = project.documents.at(-1);
  assert.equal(latest.version, 2);
  assert.equal(latest.origin, 'ai');
  assert(latest.content.includes(DOCUMENT));
  assert(latest.content.includes('company.example'));
  assert(latest.content.includes('持续更新项目文档'));
  assert(latest.content.includes('不代表客户确认'));
  assert.equal(latest.evidence.length, 1);
}

async function check({ session, presales, guidance, waitFor }) {
  const float = session.floating.webContents;
  await float.executeJavaScript('window.floatDesktop.openProjects()');
  const page = session.projects.webContents;
  const projectId = await researchReference(page, presales, waitFor);
  await page.executeJavaScript(`(async () => {
    const deadline = Date.now() + 5000;
    while (document.getElementById('toggleGuidance').disabled || document.getElementById('project').hidden) {
      if (Date.now() > deadline) throw new Error('Guidance option did not enable after research');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    document.getElementById('kind').value = 'customer';
    document.getElementById('toggleGuidance').click();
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
  // Main state can arrive before the renderer consumes the IPC update. Wait for
  // the visible hint, so slow window startup still verifies the real UI result.
  const rendered = await cue.executeJavaScript(`(async () => {
    const deadline = Date.now() + 5000;
    while (document.getElementById('hint').textContent !== ${JSON.stringify(HINT)}) {
      if (Date.now() > deadline) throw new Error('Guidance hint did not render');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    return document.getElementById('hint').textContent;
  })()`);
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
  assert(presales.store.get(projectId).documents[0].content.includes(DOCUMENT));
  await checkPostCall(presales, projectId, waitFor);
  await page.executeJavaScript('window.floatDesktop.selectProject(null)');
  console.log(
    'GUIDANCE_SMOKE_OK: company-only research, automatic reference, one-click enable, shared synthetic capture, document quotation, passive window, pause/resume, ASR outage preserves recording; cloud mocked.',
  );
}

module.exports = { services, check };
