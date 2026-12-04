'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const { parseHTML } = require('linkedom');

const { documentLinks } = require('../shared/document-links.js');

test('pre-call research shows controls and status while project documents are the only reading area', () => {
  const root = path.resolve(__dirname, '..');
  const { window, document } = parseHTML(
    fs.readFileSync(path.join(root, 'renderer/presales.html'), 'utf8'),
  );
  const context = vm.createContext({ window, document, Intl, URL });
  vm.runInContext(fs.readFileSync(path.join(root, 'shared/document-links.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'renderer/document-reader.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'renderer/presales-view.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(root, 'renderer/research-view.js'), 'utf8'), context);
  const body = '只能在项目文档显示的合成调研正文';
  const project = {
    id: 'synthetic',
    website: '',
    research: { status: 'done' },
    background: {
      summary: body,
      sources: [{ title: '合成来源', url: 'https://company.example/' }],
      retrievedAt: '2026-12-03T01:00:00Z',
    },
    documents: [
      {
        version: 1,
        title: '会前初稿',
        summary: '合成初稿',
        content: body + '\nhttps://company.example/',
        evidence: [],
      },
    ],
  };
  const view = new window.ResearchView({});
  view.render(project, { busy: [] }, false);
  window.PresalesView.documentVersion(
    project.documents[0],
    document.getElementById('documentView'),
    document.getElementById('evidence'),
  );
  const section = document.getElementById('researchProject').closest('section');
  assert(!section.textContent.includes(body));
  assert(!section.textContent.includes('https://company.example/'));
  assert.equal(section.querySelectorAll('ol').length, 0);
  assert.equal(document.getElementById('useResearchDraft'), null);
  assert(document.getElementById('researchStatus').textContent.includes('项目文档'));
  assert.equal(document.getElementById('documentView').textContent.split(body).length - 1, 1);
});

test('document source links preserve source text, reject credentials and never turn markup into HTML', () => {
  const content =
    '<script>alert(1)</script>\n来源：\n1. 官网\n   https://company.example/about\nhttps://user:pass@company.example/\nfile:///C:/private';
  const links = documentLinks(content);
  assert.equal(links.length, 1);
  assert.equal(links[0].url, 'https://company.example/about');
  assert.equal(content.slice(links[0].start, links[0].end), links[0].text);
  const { window, document } = parseHTML('<div id="body"></div><div id="evidence"></div>');
  window.documentLinks = documentLinks;
  vm.runInContext(
    fs.readFileSync(path.resolve(__dirname, '../renderer/document-reader.js'), 'utf8'),
    vm.createContext({ window, document }),
  );
  vm.runInContext(
    fs.readFileSync(path.resolve(__dirname, '../renderer/presales-view.js'), 'utf8'),
    vm.createContext({ window, document, Intl }),
  );
  let opened;
  window.PresalesView.documentVersion(
    { title: '测试', summary: '', content, evidence: [] },
    document.getElementById('body'),
    document.getElementById('evidence'),
    (index) => {
      opened = index;
    },
  );
  assert.equal(document.getElementById('body').querySelectorAll('script').length, 0);
  assert(
    document
      .getElementById('body')
      .querySelector('.document-text')
      .textContent.includes('<script>alert(1)</script>'),
  );
  assert(document.getElementById('body').textContent.includes('file:///C:/private'));
  document.querySelector('.document-text a').click();
  assert.equal(opened, 0);
});

test('customer and internal document parts have distinct headings and evidence labels', () => {
  const { window, document } = parseHTML('<div id="body"></div><div id="evidence"></div>');
  window.documentLinks = documentLinks;
  vm.runInContext(
    fs.readFileSync(path.resolve(__dirname, '../renderer/document-reader.js'), 'utf8'),
    vm.createContext({ window, document }),
  );
  const opened = [];
  const context = vm.createContext({ window, document, Intl });
  vm.runInContext(
    fs.readFileSync(path.resolve(__dirname, '../renderer/presales-view.js'), 'utf8'),
    context,
  );
  const content =
    '## 企业公开资料草稿\n\nhttps://company.example/\n\n## 客户沟通\n\n客户提出需求。\nhttps://customer.example/\n\n## 内部讨论\n\n内部认为先做试点。';
  window.PresalesView.documentVersion(
    {
      title: '分区文档',
      summary: '',
      content,
      evidence: [{ noteId: 'internal', kind: 'internal', quote: '内部原话。' }],
    },
    document.getElementById('body'),
    document.getElementById('evidence'),
    (index) => opened.push(index),
  );
  const customer = document.querySelector('[data-source="customer"]');
  const internal = document.querySelector('[data-source="internal"]');
  assert.equal(customer.querySelector('h4').textContent, '客户沟通');
  assert.equal(internal.querySelector('h4').textContent, '内部讨论');
  assert(!customer.textContent.includes('内部认为'));
  assert(!internal.textContent.includes('客户提出'));
  customer.querySelector('a').click();
  assert.deepEqual(opened, [1]);
  assert.match(document.getElementById('evidence').textContent, /内部讨论/);
});
