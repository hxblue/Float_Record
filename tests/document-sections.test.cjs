'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { reviseDocument } = require('../desktop/presales/document.cjs');
const { manualSections } = require('../desktop/presales/document-sections.cjs');

function project() {
  return {
    name: '合成项目',
    company: '合成客户',
    documents: [],
    notes: [
      { id: 'customer-note', kind: 'customer', text: '客户提出日均订单两千单。' },
      { id: 'internal-note', kind: 'internal', text: '内部建议先验证试点收益。' },
      { id: 'unknown-note', kind: 'unknown', text: '这段记录的来源还需核对。' },
    ],
  };
}

function response(input) {
  return {
    title: '合成整理',
    summary: '整理完成',
    content: input.records[0].sentences[0].text,
    evidence: [{ ref: input.records[0].ref, sentence: 1 }],
  };
}

test('customer, internal and unknown inputs are isolated and the program fixes their document sections', async () => {
  const input = project();
  const calls = [];
  const result = await reviseDocument(input, {}, new AbortController().signal, async (messages) => {
    const request = JSON.parse(messages[1].content);
    calls.push(request);
    assert.equal(new Set(request.records.map((record) => record.kind)).size, 1);
    return response(request);
  });
  assert.equal(calls.length, 3);
  for (const request of calls) {
    const kind = request.records[0].kind;
    for (const note of input.notes.filter((note) => note.kind !== kind)) {
      assert(!JSON.stringify(request).includes(note.text));
    }
  }
  const customer = result.content.split('## 客户沟通\n')[1].split('## 内部讨论\n')[0];
  const internal = result.content.split('## 内部讨论\n')[1].split('## 来源待核对\n')[0];
  assert(customer.includes(input.notes[0].text));
  assert(!customer.includes(input.notes[1].text));
  assert(internal.includes(input.notes[1].text));
  assert(!internal.includes(input.notes[2].text));
  assert.match(result.content, /## 来源待核对/);
  assert.equal(result.evidence.length, 3);
});

test('a source reference from another section is rejected before publishing a combined draft', async () => {
  await assert.rejects(
    reviseDocument(project(), {}, new AbortController().signal, async () => ({
      title: '错误分类',
      summary: '错误',
      content: '不应发布',
      evidence: [{ ref: 'R2', sentence: 1 }],
    })),
    /引用未通过/,
  );
});

test('an empty side has an explicit placeholder and does not cause a model call', async () => {
  const input = project();
  input.notes = input.notes.filter((note) => note.kind === 'internal');
  let calls = 0;
  const result = await reviseDocument(input, {}, new AbortController().signal, async (messages) => {
    calls++;
    return response(JSON.parse(messages[1].content));
  });
  assert.equal(calls, 1);
  assert.match(result.content, /## 客户沟通\n\n尚无客户沟通记录/);
  assert.match(result.content, /## 内部讨论/);
  assert(!result.content.includes('## 来源待核对'));
});

test('a failure in the second section rejects the whole generation and cancellation stops further requests', async () => {
  let calls = 0;
  await assert.rejects(
    reviseDocument(project(), {}, new AbortController().signal, async (messages) => {
      if (++calls === 2) {
        throw new Error('synthetic offline');
      }
      return response(JSON.parse(messages[1].content));
    }),
    /offline/,
  );
  assert.equal(calls, 2);
  const controller = new AbortController();
  calls = 0;
  await assert.rejects(
    reviseDocument(project(), {}, controller.signal, async (messages) => {
      calls++;
      controller.abort();
      return response(JSON.parse(messages[1].content));
    }),
  );
  assert.equal(calls, 1);
});

test('manual prose stays separate unless the user has placed it in a named source section', async () => {
  const input = project();
  input.documents.push({
    origin: 'manual',
    title: '人工稿',
    content: '未分类人工方案不能默认为客户确认。',
  });
  const result = await reviseDocument(input, {}, new AbortController().signal, async (messages) => {
    const request = JSON.parse(messages[1].content);
    assert.equal(request.currentDocument, null);
    return response(request);
  });
  assert.match(result.content, /## 人工参考（来源待核对）/);
  assert.match(result.content, /未分类人工方案不能默认为客户确认/);
  input.documents[0].content = '## 客户沟通\n\n客户人工补充。\n\n## 内部讨论\n\n内部人工补充。';
  await reviseDocument(input, {}, new AbortController().signal, async (messages) => {
    const request = JSON.parse(messages[1].content);
    if (request.section.kind === 'customer') {
      assert.equal(request.currentDocument.content, '客户人工补充。');
      assert(!JSON.stringify(request).includes('内部人工补充'));
    }
    return response(request);
  });
});

test('manual edits outside classified chapters and repeated source headings are retained', () => {
  const result = manualSections(
    {
      content:
        '## 企业公开资料草稿\n人工修订的背景。\n## 客户沟通\n第一次客户补充。\n## 客户沟通\n第二次客户补充。\n## 内部讨论\n内部建议。',
    },
    '## 企业公开资料草稿\n原始联网资料。',
  );
  assert(result.sections.customer.includes('第一次客户补充'));
  assert(result.sections.customer.includes('第二次客户补充'));
  assert(result.unclassified.includes('人工修订的背景'));
  assert.equal(result.sections.internal, '内部建议。');
  const sameResearch = manualSections(
    { content: '## 企业公开资料草稿\n\n背景原文。\n\n## 客户沟通\n\n客户原文。' },
    '## 企业公开资料草稿\n\n背景原文。',
  );
  assert.equal(sameResearch.unclassified, '');
});
