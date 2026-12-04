'use strict';

const { researchMarkdown } = require('./research.cjs');

const SECTIONS = [
  {
    kind: 'customer',
    title: '客户沟通',
    empty: '尚无客户沟通记录。',
    note: '来自客户交流的记录；记录归属和客户确认仍需核对。',
  },
  {
    kind: 'internal',
    title: '内部讨论',
    empty: '尚无内部讨论记录。',
    note: '内部分析、建议与假设，不代表客户已确认需求。',
  },
  {
    kind: 'unknown',
    title: '来源待核对',
    empty: '尚无来源待核对记录。',
    note: '来源未明确，不自动归入客户沟通或内部讨论。',
  },
];

// Only explicit source headings can carry manual prose into a source-specific
// request. Unclassified manual text is preserved separately, never guessed.
function manualSections(manual, publicDraft = '') {
  const sections = {};
  if (!manual?.content) {
    return { sections, unclassified: '' };
  }
  const parts = [...manual.content.matchAll(/^## ([^\n]+)\n/gm)];
  if (!parts.some((part) => SECTIONS.some((section) => section.title === part[1].trim()))) {
    return { sections, unclassified: manual.content };
  }
  const other = [manual.content.slice(0, parts[0].index).trim()];
  for (const [index, part] of parts.entries()) {
    const body = manual.content.slice(part.index + part[0].length, parts[index + 1]?.index).trim();
    const section = SECTIONS.find((item) => item.title === part[1].trim());
    if (section) {
      sections[section.kind] = [sections[section.kind], body].filter(Boolean).join('\n\n');
    } else if (
      (part[0] + body).trim().replace(/\s+/g, ' ') !== publicDraft.trim().replace(/\s+/g, ' ')
    ) {
      other.push(body);
    }
  }
  return { sections, unclassified: other.filter(Boolean).join('\n\n') };
}

function childContent(content) {
  return content.replace(/^#{1,6}[ \t]+/gm, '### ');
}

function combineSections(project, results, manual) {
  const paragraphs = project.background ? [researchMarkdown(project)] : [];
  for (const section of SECTIONS) {
    const result = results.find((item) => item.kind === section.kind);
    const content = result?.content || manual.sections[section.kind];
    if (section.kind === 'unknown' && !content) {
      continue;
    }
    paragraphs.push(
      `## ${section.title}\n\n${content ? section.note + '\n\n' + childContent(content) : section.empty}`,
    );
  }
  if (manual.unclassified) {
    paragraphs.push('## 人工参考（来源待核对）\n\n' + childContent(manual.unclassified));
  }
  const content = paragraphs.join('\n\n');
  if (content.length > 50000) {
    throw new Error('分区文档超过整理容量，请拆分项目，旧文档已保留。');
  }
  return {
    title: (project.name + ' 项目文档').slice(0, 200),
    content,
    summary: '按客户沟通与内部讨论分别整理；来源待核对内容与公开资料单列。',
    noteIds: results.flatMap((item) => item.noteIds),
    evidence: results.flatMap((item) =>
      item.evidence.map((source) => ({ ...source, kind: item.kind })),
    ),
    origin: 'ai',
  };
}

module.exports = { SECTIONS, manualSections, combineSections };
