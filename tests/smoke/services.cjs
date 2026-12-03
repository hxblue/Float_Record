'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { app, safeStorage } = require('electron');

const { researchCompany } = require('../../desktop/presales/research.cjs');
const { ServiceConfig } = require('../../desktop/service-config.cjs');
const {
  researchKey,
  serviceConfiguration,
  serviceStore,
} = require('../../desktop/service-settings.cjs');
const { streamAsr } = require('../../desktop/stream-asr.cjs');

async function checkConnections() {
  const config = serviceConfiguration();
  assert.equal(config.cloud.key, 'synthetic-document-key');
  assert.equal(config.cloud.endpoint, 'https://relay.example/v1/chat/completions');
  let sent = false;
  await researchCompany(
    { company: '合成企业' },
    researchKey(),
    new AbortController().signal,
    async (_url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer synthetic-dashscope-key');
      sent = true;
      return {
        ok: true,
        json: async () => ({
          output: {
            choices: [{ finish_reason: 'stop', message: { content: '合成调研结果' } }],
            search_info: {
              search_results: [{ title: '合成来源', url: 'https://company.example' }],
            },
          },
        }),
      };
    },
  );
  assert(sent);
  const segment = streamAsr(
    () => {},
    (_url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer synthetic-dashscope-key');
      return { close() {} };
    },
  );
  segment.ready.catch(() => {});
  segment.cancel();
}

async function checkSaved(page, waitFor) {
  await waitFor(() => serviceStore().summary().revision === 1, 'encrypted settings saved');
  const summary = await page.executeJavaScript('window.floatDesktop.readServiceSettings()');
  assert.equal(summary.ok, true);
  assert.equal(summary.settings.hasDashscopeKey, true);
  assert(!JSON.stringify(summary).includes('synthetic-'));
  const disk = fs.readFileSync(serviceStore().filename, 'utf8');
  assert(!disk.includes('synthetic-'));
  const reopened = await new ServiceConfig(app.getPath('userData'), safeStorage).load();
  assert.equal(reopened.read().dashscopeKey, 'synthetic-dashscope-key');
  assert.equal(reopened.read().modelKey, 'synthetic-document-key');
  await checkConnections();
  await page.executeJavaScript(`(async () => {
    while(!document.getElementById('serviceSettingsStatus').textContent.includes('已保存'))await new Promise(resolve=>setTimeout(resolve,20));
    if(document.getElementById('serviceModelKey').value)throw Error('Saved key returned to form');
    document.getElementById('serviceSettingsForm').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  })()`);
  await waitFor(
    () => serviceStore().summary().revision === 2,
    'empty keys preserve existing values',
  );
  assert.equal(serviceStore().summary().hasModelKey, true);
}

async function check({ session, waitFor }) {
  await session.settings.webContents.executeJavaScript(
    `document.getElementById('openServiceSettingsButton').click(); void 0`,
  );
  await waitFor(() => !!session.projects, 'service settings host');
  const page = session.projects.webContents;
  await page.executeJavaScript(`(async () => {
    const deadline=Date.now()+5000;
    while(!document.getElementById('serviceSettingsDialog')?.open){
      if(Date.now()>deadline)throw Error('Service settings did not open');
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    document.getElementById('serviceDashscopeKey').value='synthetic-dashscope-key';
    const provider=document.getElementById('serviceProvider');
    provider.value='compatible';provider.dispatchEvent(new Event('change'));
    document.getElementById('serviceBaseUrl').value='https://relay.example/v1';
    document.getElementById('serviceModel').value='company-model';
    document.getElementById('serviceModelKey').value='synthetic-document-key';
    document.getElementById('serviceSettingsForm').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  })()`);
  await checkSaved(page, waitFor);
  for (const method of [
    'readServiceSettings()',
    'saveServiceSettings({revision:2,clearModelKey:true})',
  ]) {
    const denied = await session.floating.webContents.executeJavaScript(
      'window.floatDesktop.' + method,
    );
    assert.equal(denied.ok, false);
  }
  const invalid = await page.executeJavaScript(
    `window.floatDesktop.saveServiceSettings({revision:2,provider:'compatible',baseUrl:'http://relay.example',model:'company-model'})`,
  );
  assert.equal(invalid.ok, false);
  assert.equal(serviceStore().summary().revision, 2);
  await page.executeJavaScript(`document.getElementById('serviceSettingsDialog').scrollTop=0;
    new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
  const directory = path.join(__dirname, '../../desktop/.diagnostics');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, 'service-settings-smoke.png'),
    (await page.capturePage()).toPNG(),
  );
  await page.executeJavaScript(`document.getElementById('closeServiceSettings').click();
    document.getElementById('configureServices').click(); void 0`);
  await page.executeJavaScript(`(async () => {
    while(!document.getElementById('serviceSettingsDialog').open)await new Promise(resolve=>setTimeout(resolve,20));
    if(document.getElementById('serviceDashscopeKey').value)throw Error('Secret reappeared');
    document.getElementById('clearModelKey').checked=true;
    document.getElementById('serviceSettingsForm').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  })()`);
  await waitFor(() => serviceStore().summary().revision === 3, 'explicit key deletion');
  assert.equal(serviceStore().summary().hasModelKey, false);
  assert.equal(serviceStore().summary().hasDashscopeKey, true);
  console.log(
    'SERVICES_SMOKE_OK: settings entry, native encrypted persistence/reopen, redacted reads, empty-key retention, explicit clear, sender and URL rejection, shared ASR/research/document configuration; no real network.',
  );
}

module.exports = { check };
