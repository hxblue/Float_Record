'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { shell } = require('electron');

const { researchCompany } = require('../../desktop/presales/research.cjs');
const documentReader = require('./document-reader.cjs');

const SUMMARY =
  '合成物流企业公开资料显示其主营智能物流业务。[ref_1] 项目业务量与采购需求仍待核实。';
function services() {
  return {
    researchKey: () => 'synthetic',
    research: (project, key, signal) =>
      researchCompany(project, key, signal, async () => ({
        ok: true,
        json: async () => ({
          output: {
            choices: [{ finish_reason: 'stop', message: { content: SUMMARY } }],
            search_info: {
              search_results: [{ title: '合成企业官网', url: 'https://company.example/about' }],
            },
          },
        }),
      })),
  };
}

async function refreshExisting(page, presales, projectId, waitFor) {
  const documents = presales.store.get(projectId).documents;
  await page.executeJavaScript(`document.getElementById('researchWebsite').value='https://company.example';
    document.getElementById('researchProject').click(); void 0`);
  await waitFor(() => {
    const project = presales.store.get(projectId);
    return (
      project.research.status === 'done' &&
      project.background.website === 'https://company.example/'
    );
  }, 'existing project research refresh');
  assert.equal(presales.store.read().projects.length, 1);
  assert.deepEqual(presales.store.get(projectId).documents, documents);
  const invalid = await page.executeJavaScript(
    `window.floatDesktop.openResearchSource({projectId:${JSON.stringify(projectId)},index:99})`,
  );
  assert.equal(invalid.ok, false);
}

async function checkOptionalWebsite(page, presales, projectId, waitFor) {
  const previous = presales.store.get(projectId).background.retrievedAt;
  await page.executeJavaScript(`(async () => {
    const field=document.getElementById('researchWebsite');
    if(field.required || field.closest('details').open)throw Error('Website should be optional and collapsed');
    field.value='只有公司名称';document.getElementById('researchProject').click();
    const deadline=Date.now()+3000;
    while(!document.getElementById('notice').textContent.includes('官网可留空')){
      if(Date.now()>deadline)throw Error('Optional website error was not shown');
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    field.value='';document.getElementById('researchProject').click();
  })()`);
  await waitFor(() => {
    const project = presales.store.get(projectId);
    return project.research.status === 'done' && project.background.retrievedAt !== previous;
  }, 'retry research using only company name');
  assert.equal(presales.store.get(projectId).website, '');
  assert.equal(await page.executeJavaScript(`document.getElementById('notice').hidden`), true);
}

async function checkMissingKey(page, presales, projectId, waitFor) {
  await waitFor(
    () => !presales.jobs.running.has(projectId),
    'research complete before config check',
  );
  const before = presales.store.get(projectId);
  const readKey = presales.jobs.services.researchKey;
  presales.jobs.services.researchKey = () => '';
  try {
    await page.executeJavaScript(`document.getElementById('researchProject').click(); void 0`);
    await page.executeJavaScript(`(async () => {
      const deadline=Date.now()+3000;
      while(!document.getElementById('serviceSettingsDialog').open){
        if(Date.now()>deadline)throw Error('Missing key did not open service settings');
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      if(!document.getElementById('serviceSettingsStatus').textContent.includes('百炼 API Key'))throw Error('Missing key explanation not shown');
      document.getElementById('closeServiceSettings').click();
    })()`);
    assert.deepEqual(presales.store.get(projectId), before);
    assert.equal(presales.jobs.running.has(projectId), false);
  } finally {
    presales.jobs.services.researchKey = readKey;
  }
}

async function checkDocumentSource(page, presales, projectId, waitFor) {
  const result = {
    summary: SUMMARY,
    sources: [{ title: '后来更新的来源', url: 'https://new-source.example/' }],
  };
  presales.store.saveResearch(projectId, result);
  const opened = [];
  const original = shell.openExternal;
  shell.openExternal = async (url) => {
    opened.push(url);
  };
  try {
    await page.executeJavaScript(
      `document.querySelector('#documentView .document-text a').click(); void 0`,
    );
    await waitFor(() => opened.length === 1, 'source opened from selected document');
    assert.equal(opened[0], 'https://company.example/about');
    assert.notEqual(opened[0], presales.store.get(projectId).background.sources[0].url);
    const invalid = await page.executeJavaScript(
      `window.floatDesktop.openResearchSource({projectId:${JSON.stringify(projectId)},version:999,index:0})`,
    );
    assert.equal(invalid.ok, false);
  } finally {
    shell.openExternal = original;
  }
}

async function checkDocumentEdit(page, presales, projectId, waitFor) {
  const previousVersions = presales.store.get(projectId).documents.length;
  await page.executeJavaScript(`document.getElementById('editDocument').click(); void 0`);
  await page.executeJavaScript(`(async () => {
    const deadline=Date.now()+4000;
    while(!document.getElementById('documentContent').value.includes('不代表客户确认')) {
      if(Date.now()>deadline)throw Error('Research draft did not enter editor');
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    document.getElementById('documentForm').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  })()`);
  await waitFor(
    () => presales.store.get(projectId).documents.length === previousVersions + 1,
    'reviewed research draft save',
  );
  assert.match(presales.store.get(projectId).documents.at(-1).content, /company.example/);
}

async function check({ session, presales, waitFor }) {
  const floating = session.floating.webContents;
  assert.equal((await floating.executeJavaScript('window.floatDesktop.openProjects()')).ok, true);
  const page = session.projects.webContents;
  await page.executeJavaScript(`document.getElementById('newResearch').click();
    document.querySelector('#companyResearchForm [name="company"]').value='合成物流企业';
    document.getElementById('companyResearchForm').requestSubmit(); void 0`);
  await waitFor(
    () => presales.store.read().projects[0]?.research?.status === 'done',
    'company-only research',
  );
  const projectId = presales.store.read().projects[0].id;
  await page.executeJavaScript(`(async () => {
    const deadline=Date.now()+5000;
    while(!document.getElementById('documentView').textContent.includes('智能物流业务')) {
      if(Date.now()>deadline)throw Error('Research output did not render');
      await new Promise(resolve=>setTimeout(resolve,20));
    }
  })()`);
  const project = presales.store.get(projectId);
  assert.equal(project.owner, '');
  assert.equal(project.documents.length, 1);
  assert.equal(project.documents[0].origin, 'research');
  assert.equal(presales.store.read().binding, null);
  await checkMissingKey(page, presales, projectId, waitFor);
  await checkOptionalWebsite(page, presales, projectId, waitFor);
  await page.executeJavaScript(`document.getElementById('toggleGuidance').click(); void 0`);
  await waitFor(
    () => presales.store.read().binding?.guidance === true,
    'research reference enables guidance directly',
  );
  await page.executeJavaScript(`(async () => {
    const deadline=Date.now()+3000;
    while(!document.getElementById('guideStatus').textContent.includes('已开启')){
      if(Date.now()>deadline)throw Error('Guidance enable status did not render');
      await new Promise(resolve=>setTimeout(resolve,20));
    }
  })()`);
  const denied = await floating.executeJavaScript(
    'window.floatDesktop.startCompanyResearch({company:"不应创建"})',
  );
  assert.equal(denied.ok, false);
  await checkDocumentEdit(page, presales, projectId, waitFor);
  await refreshExisting(page, presales, projectId, waitFor);
  await checkDocumentSource(page, presales, projectId, waitFor);
  await documentReader.check({ session, presales, projectId });
  assert.equal(
    await page.executeJavaScript(
      `document.querySelector('[aria-label="会前调研"]').textContent.includes('智能物流业务')`,
    ),
    false,
  );
  await page.executeJavaScript(`document.getElementById('projectName').scrollIntoView();
    new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
  const output = path.join(__dirname, '../../desktop/.diagnostics');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, 'research-smoke.png'), (await page.capturePage()).toPNG());
  console.log(
    'RESEARCH_SMOKE_OK: company-name-only UI, sourced background, reviewed draft, existing project refresh, invalid source and sender rejection; search provider mocked.',
  );
}

module.exports = { services, check };
