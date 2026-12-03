'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { ProjectJobs } = require('../desktop/presales/jobs.cjs');
const {
  publicUrl,
  researchCompany,
  researchMarkdown,
  researchResult,
} = require('../desktop/presales/research.cjs');
const { ProjectStore } = require('../desktop/presales/store.cjs');
const { documentInput, resolveDraft } = require('../desktop/presales/document.cjs');

const SUMMARY = '合成企业从事智能物流业务。[ref_1] 实际业务量与客户需求仍待交流核实。';
function payload(sources = [{ title: '企业官网', url: 'https://company.example/about' }]) {
  return {
    output: {
      choices: [{ finish_reason: 'stop', message: { content: SUMMARY } }],
      search_info: { search_results: sources },
    },
  };
}
function fixture(context) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'float-research-'));
  context.after(() => {
    assert.equal(path.dirname(directory), os.tmpdir());
    assert(path.basename(directory).startsWith('float-research-'));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const store = new ProjectStore(directory);
  const projectId = store.createResearch({ company: '合成物流企业' });
  return { directory, store, projectId };
}

test('a company name alone creates a durable research project without inventing customer facts', (context) => {
  const { store, projectId, directory } = fixture(context);
  const project = new ProjectStore(directory).get(projectId);
  assert.match(project.number, /^RESEARCH-/);
  assert.equal(project.company, '合成物流企业');
  assert.equal(project.owner, '');
  assert.equal(project.website, '');
  assert.deepEqual(project.notes, []);
  assert.deepEqual(project.requirements, []);
  assert.equal(store.read().binding, null);
  assert.throws(() => store.createResearch({ company: '' }), /填写完整/);
  assert.throws(
    () => store.createResearch({ company: '测试', website: 'javascript:alert(1)' }),
    /HTTP/,
  );
  assert.equal(store.read().projects.length, 1);
});

test('blank optional websites are absent while explicitly supplied invalid websites remain rejected', (context) => {
  const { store, projectId, directory } = fixture(context);
  for (const value of [undefined, '', '   ', '\t\n']) {
    assert.equal(publicUrl(value, true), '');
    store.setWebsite(projectId, value);
    assert.equal(new ProjectStore(directory).get(projectId).website, '');
  }
  assert.throws(() => publicUrl('https://', true), /官网可留空/);
  assert.throws(() => publicUrl('天津申泰柯', true), /官网可留空/);
  assert.throws(() => publicUrl(''), /网址/);
  assert.throws(() => publicUrl('javascript:alert(1)', true), /HTTP/);
});

test('search requests preserve voice-desk public-search flags and send no private project content', async () => {
  let requests = 0;
  const project = {
    company: '合成物流企业',
    name: '会前调研',
    website: 'https://company.example',
    notes: [{ text: '不应发送的私人录音' }],
    documents: [{ content: '不应发送的内部方案' }],
  };
  const result = await researchCompany(
    project,
    'synthetic-dashscope',
    new AbortController().signal,
    async (url, options) => {
      requests++;
      assert.equal(new URL(url).origin, 'https://dashscope.aliyuncs.com');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.Authorization, 'Bearer synthetic-dashscope');
      const body = JSON.parse(options.body);
      assert.equal(body.parameters.enable_search, true);
      assert.equal(body.parameters.search_options.enable_source, true);
      assert.equal(body.parameters.search_options.forced_search, true);
      const query = JSON.parse(body.input.messages[1].content);
      assert.equal(query.company, project.company);
      assert.equal(query.website, 'https://company.example/');
      assert(!options.body.includes('不应发送'));
      return { ok: true, json: async () => payload() };
    },
  );
  assert.equal(requests, 1);
  assert.equal(result.summary, SUMMARY);
  assert.equal(result.sources.length, 1);
  assert(Number.isFinite(Date.parse(result.retrievedAt)));
});

test('empty sources and truncated results are rejected; invalid links are never accepted', () => {
  assert.throws(() => researchResult(payload([])), /公开来源/);
  const truncated = payload();
  truncated.output.choices[0].finish_reason = 'length';
  assert.throws(() => researchResult(truncated), /完整结果/);
  const result = researchResult(
    payload([
      { url: 'javascript:alert(1)' },
      { url: 'file:///C:/private' },
      { url: 'https://user:pass@company.example' },
      { title: '来源一', url: 'https://company.example/' },
      { title: '重复', url: 'https://company.example/' },
    ]),
  );
  assert.equal(result.sources.length, 1);
  assert.throws(() => publicUrl('data:text/html,hello'), /HTTP/);
});

test('research creates an initial reference document without inventing customer evidence', async (context) => {
  const { store, projectId, directory } = fixture(context);
  const jobs = new ProjectJobs(store, () => {}, {
    configuration: () => {
      throw new Error('Document organizer is intentionally absent');
    },
    researchKey: () => 'synthetic',
    research: async () => researchResult(payload()),
  });
  context.after(() => jobs.close());
  await jobs.research(projectId);
  const project = new ProjectStore(directory).get(projectId);
  assert.equal(project.background.summary, SUMMARY);
  assert.equal(project.research.status, 'done');
  assert.equal(project.documents.length, 1);
  assert.equal(project.documents[0].origin, 'research');
  assert.match(project.documents[0].content, /不代表客户确认/);
  assert.match(project.documents[0].content, /company.example/);
  assert.deepEqual(project.documents[0].evidence, []);
  store.bind({ projectId, kind: 'customer', guidance: true });
  assert.equal(store.read().binding.guidance, true);
  assert.deepEqual(project.requirements, []);
  assert.deepEqual(project.notes, []);
  assert.match(researchMarkdown(project), /不代表客户确认/);
  assert.match(researchMarkdown(project), /https:\/\/company.example/);
});

test('research reference versions refresh safely and never replace a manual document', (context) => {
  const { store, projectId } = fixture(context);
  store.saveResearch(projectId, researchResult(payload()));
  const initial = store.get(projectId).documents[0];
  store.saveResearch(projectId, {
    ...researchResult(payload()),
    summary: '更新的公开背景，仍待核实。',
  });
  assert.equal(store.get(projectId).documents.length, 2);
  assert.deepEqual(store.get(projectId).documents[0], initial);
  assert.throws(
    () => store.saveDocument(projectId, { title: '旧编辑', content: '尚未保存' }, 0),
    /文档已更新/,
  );
  store.saveDocument(
    projectId,
    { title: '人工方案', content: '人工保留的产品方案', summary: '人工方案', origin: 'manual' },
    2,
  );
  const documents = store.get(projectId).documents;
  store.saveResearch(projectId, { ...researchResult(payload()), summary: '再次检索的公开背景' });
  assert.deepEqual(store.get(projectId).documents, documents);
  store.addNote(projectId, { kind: 'customer', text: '客户说明当前仍在核实业务量。' });
  const input = documentInput(store.get(projectId));
  assert.equal(input.publicResearch.summary, '再次检索的公开背景');
  assert.equal(input.publicResearch.sources.length, 1);
  assert.equal(input.currentDocument.content, '人工保留的产品方案');
  assert.equal(input.records.length, 1);
  const result = resolveDraft(store.get(projectId), input.records, {
    title: '沟通整理',
    content: '业务量仍待核实。',
    summary: '待核实',
    evidence: [{ ref: 'R1', sentence: 1 }],
  });
  assert.match(result.content, /再次检索的公开背景/);
  assert.match(result.content, /company.example/);
  assert.match(result.content, /业务量仍待核实/);
  assert.match(result.content, /不代表客户确认/);
});

test('older archives with research but no documents can enable guidance without a manual copy', (context) => {
  const { store, projectId, directory } = fixture(context);
  store.saveResearch(projectId, researchResult(payload()));
  const archive = store.read();
  archive.projects[0].documents = [];
  fs.writeFileSync(store.filename, JSON.stringify(archive));
  const reopened = new ProjectStore(directory);
  assert.equal(reopened.get(projectId).documents[0].origin, 'research');
  reopened.bind({ projectId, kind: 'customer', guidance: true });
  const again = new ProjectStore(directory).get(projectId);
  assert.equal(again.documents.length, 1);
  assert.match(again.documents[0].content, /company.example/);
});

test('failed or cancelled refresh keeps prior research and discards late results', async (context) => {
  const { store, projectId } = fixture(context);
  store.saveResearch(projectId, researchResult(payload()));
  const original = store.get(projectId).background;
  const originalDocuments = store.get(projectId).documents;
  const deferred = Promise.withResolvers();
  const jobs = new ProjectJobs(store, () => {}, {
    researchKey: () => 'synthetic',
    research: () => deferred.promise,
  });
  context.after(() => jobs.close());
  const operation = jobs.research(projectId);
  await Promise.resolve();
  assert.throws(() => jobs.research(projectId), /正在处理/);
  jobs.cancel(projectId);
  deferred.resolve({ ...researchResult(payload()), summary: '不应覆盖的迟到结果' });
  await operation;
  assert.deepEqual(store.get(projectId).background, original);
  assert.deepEqual(store.get(projectId).documents, originalDocuments);
  assert.equal(store.get(projectId).research.status, 'cancelled');
  jobs.services.research = async () => {
    throw new Error('synthetic offline');
  };
  await jobs.research(projectId);
  assert.deepEqual(store.get(projectId).background, original);
  assert.equal(store.get(projectId).research.status, 'failed');
  assert.deepEqual(store.get(projectId).documents, originalDocuments);
});

test('opening an interrupted research archive preserves the last success and waits for explicit retry', (context) => {
  const { store, projectId, directory } = fixture(context);
  store.saveResearch(projectId, researchResult(payload()));
  store.commit(projectId, (project) => {
    project.research = { status: 'preparing', error: '' };
  });
  const reopened = new ProjectStore(directory).get(projectId);
  assert.equal(reopened.research.status, 'failed');
  assert.match(reopened.research.error, /中断/);
  assert.equal(reopened.background.summary, SUMMARY);
});

test('missing keys and provider bodies cannot leak into research errors', async () => {
  await assert.rejects(researchCompany({}, '', new AbortController().signal), /服务配置/);
  await assert.rejects(
    researchCompany({ company: '测试' }, 'synthetic', new AbortController().signal, async () => ({
      ok: false,
      status: 401,
      json: () => assert.fail('provider body must not be read'),
    })),
    /HTTP 401/,
  );
});

test('a company-only archive survives missing configuration and can be researched after retry', async (context) => {
  const { store, projectId } = fixture(context);
  const jobs = new ProjectJobs(store, () => {}, { researchKey: () => '' });
  context.after(() => jobs.close());
  await jobs.research(projectId);
  assert.equal(store.get(projectId).research.status, 'failed');
  assert.match(store.get(projectId).research.error, /服务配置/);
  assert.equal(store.get(projectId).background, undefined);
  store.setWebsite(projectId, 'https://company.example');
  jobs.services.researchKey = () => 'synthetic';
  jobs.services.research = async (project) => {
    assert.equal(project.website, 'https://company.example/');
    return researchResult(payload());
  };
  await jobs.research(projectId);
  assert.equal(store.get(projectId).research.status, 'done');
  assert.equal(store.read().projects.length, 1);
});

test('malformed persisted research cannot break rendering or replace the original archive', (context) => {
  const { store, projectId, directory } = fixture(context);
  store.saveResearch(projectId, researchResult(payload()));
  for (const corrupt of [
    (background) => {
      background.retrievedAt = 'invalid';
    },
    (background) => {
      background.sources[0].url = 'file:///C:/private';
    },
    (background) => {
      background.sources = {};
    },
  ]) {
    const archive = store.read();
    corrupt(archive.projects[0].background);
    const original = JSON.stringify(archive);
    fs.writeFileSync(store.filename, original);
    const reopened = new ProjectStore(directory);
    assert.match(reopened.warning, /原文件已保留/);
    assert.throws(() => reopened.createResearch({ company: '不可覆盖' }), /原文件已保留/);
    assert.equal(fs.readFileSync(store.filename, 'utf8'), original);
  }
});
