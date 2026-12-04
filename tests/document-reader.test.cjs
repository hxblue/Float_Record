'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const { parseHTML } = require('linkedom');

const { documentLinks } = require('../shared/document-links.js');

function reader() {
  const { document, window } = parseHTML('<div></div>');
  window.documentLinks = documentLinks;
  vm.runInContext(
    fs.readFileSync(path.resolve(__dirname, '../renderer/document-reader.js'), 'utf8'),
    vm.createContext({ window, document }),
  );
  return window.DocumentReader;
}

test('a pre-call draft with no conversation is a neutral state while real errors stay visible', () => {
  const view = reader();
  const project = {
    notes: [],
    documents: [{ version: 1 }],
    documentError: '请先添加沟通记录；记录超过整理容量时请拆分项目，旧文档已保留。',
  };
  const empty = view.state(project, false);
  assert.equal(empty.tone, 'neutral');
  assert.match(empty.title, /会前资料/);
  assert(!empty.message.includes('超过整理容量'));
  assert.equal(empty.canUpdate, false);
  const failed = view.state({ ...project, documentError: 'HTTP 401，请检查服务配置。' }, false);
  assert.equal(failed.tone, 'warning');
  assert.match(failed.message, /401/);
  const capacity = view.state({ ...project, notes: [{}] }, false);
  assert.equal(capacity.tone, 'warning');
  assert.match(capacity.message, /超过整理容量/);
});

test('document markup becomes readable blocks without executing HTML or changing source actions', () => {
  const view = reader();
  const actions = [];
  const body = view.render(
    '## 企业公开资料草稿\n\n这是 **重点**。\n\n- 第一条\n- 第二条\n\n<script>alert(1)</script>\n\nhttps://company.example/about',
    (index) => actions.push(index),
    2,
  );
  assert.equal(body.querySelector('h4').textContent, '企业公开资料草稿');
  assert.equal(body.querySelector('strong').textContent, '重点');
  assert.equal(body.querySelectorAll('li').length, 2);
  assert.equal(body.querySelectorAll('script').length, 0);
  assert(body.textContent.includes('<script>alert(1)</script>'));
  assert(!body.textContent.includes('## 企业公开资料草稿'));
  body.querySelector('a').click();
  assert.deepEqual(actions, [2]);
});

test('source numbering and action indices survive code blocks and separate numbered source entries', () => {
  const view = reader();
  const actions = [];
  const content =
    '```text\nhttps://code.example/\n```\n\n3. 第三项\nhttps://third.example/\n\n4. 第四项\nhttps://fourth.example/';
  const body = view.render(content, (index) => actions.push(index));
  assert.equal(body.querySelector('ol').getAttribute('start'), '3');
  const links = body.querySelectorAll('a');
  assert.equal(links.length, 2);
  links[0].click();
  links[1].click();
  assert.deepEqual(actions, [1, 2]);
});
