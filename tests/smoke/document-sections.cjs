'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { reviseDocument } = require('../../desktop/presales/document.cjs');

const CUSTOMER = '客户表示每天处理两千单，需要确认峰值统计周期。';
const INTERNAL = '内部建议先做小范围试点，评估收益后再扩展。';
const UNKNOWN = '这条消息来自未核实的会议片段，归属需要核对。';

function services() {
  return {
    configuration: () => ({ asrKey: 'synthetic', cloud: {} }),
    revise: (project, cloud, signal) =>
      reviseDocument(project, cloud, signal, async (messages) => {
        const input = JSON.parse(messages[1].content);
        assert(input.records.every((record) => record.kind === input.section.kind));
        return {
          title: '合成分区',
          summary: '按来源整理',
          content: input.records
            .map((record) => record.sentences.map((sentence) => sentence.text).join(''))
            .join('\n'),
          evidence: input.records.map((record) => ({ ref: record.ref, sentence: 1 })),
        };
      }),
  };
}

async function checkDisplay(page) {
  await page.executeJavaScript(`(async () => {
    const deadline=Date.now()+5000;
    while(!document.querySelector('#documentView [data-source="internal"]')){
      if(Date.now()>deadline)throw Error('Document source sections not rendered');
      await new Promise(resolve=>setTimeout(resolve,20));
    }
  })()`);
  const customer = await page.executeJavaScript(
    `document.querySelector('#documentView [data-source="customer"]').textContent`,
  );
  const internal = await page.executeJavaScript(
    `document.querySelector('#documentView [data-source="internal"]').textContent`,
  );
  assert(customer.includes(CUSTOMER));
  assert(!customer.includes(INTERNAL));
  assert(internal.includes(INTERNAL));
  assert(!internal.includes(CUSTOMER));
  assert.match(
    await page.executeJavaScript(`document.getElementById('evidence').textContent`),
    /客户沟通.*内部讨论/s,
  );
  await page.executeJavaScript(`document.querySelector('#documentView [data-source="customer"]').scrollIntoView({block:'start'});
    new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
  const output = path.join(__dirname, '../../desktop/.diagnostics');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(
    path.join(output, 'document-sections-smoke.png'),
    (await page.capturePage()).toPNG(),
  );
}

async function check({ session, presales, waitFor }) {
  await session.floating.webContents.executeJavaScript('window.floatDesktop.openProjects()');
  const page = session.projects.webContents;
  const created = await page.executeJavaScript(
    `window.floatDesktop.createProject({number:'SECTIONS-1',name:'分区沟通文档',company:'合成测试客户',owner:'测试'})`,
  );
  assert.equal(created.ok, true);
  for (const [kind, text] of [
    ['customer', CUSTOMER],
    ['internal', INTERNAL],
    ['unknown', UNKNOWN],
  ]) {
    const saved = await page.executeJavaScript(
      `window.floatDesktop.addProjectNote(${JSON.stringify({ projectId: created.id, kind, text })})`,
    );
    assert.equal(saved.ok, true);
  }
  const started = await page.executeJavaScript(
    `window.floatDesktop.updateProjectDocument({projectId:${JSON.stringify(created.id)}})`,
  );
  assert.equal(started.ok, true);
  await waitFor(
    () => presales.store.get(created.id).documents.length === 1,
    'mixed document source grouping',
  );
  const document = presales.store.get(created.id).documents[0];
  assert.deepEqual(
    document.evidence.map((source) => source.kind),
    ['customer', 'internal', 'unknown'],
  );
  await checkDisplay(page);
  await page.executeJavaScript(`document.getElementById('editDocument').click(); void 0`);
  const edit = await page.executeJavaScript(`document.getElementById('documentContent').value`);
  assert(edit.includes('## 客户沟通'));
  assert(edit.includes('## 内部讨论'));
  assert(edit.includes('## 来源待核对'));
  console.log(
    'DOCUMENT_SECTIONS_SMOKE_OK: mixed source records, isolated generation, fixed customer/internal sections, unknown kept separate, typed evidence, editable combined document; cloud mocked.',
  );
}

module.exports = { services, check };
