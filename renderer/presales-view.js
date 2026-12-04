'use strict';

const labels = {
  queued: '等待处理',
  preparing: '准备录音',
  transcribing: '转写中',
  updating: '更新文档',
  done: '文档已更新',
  failed: '处理未完成',
  cancelled: '已停止',
};
const kinds = { unknown: '类型待核对', internal: '内部讨论', customer: '客户沟通' };
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' });

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) {
    node.textContent = content;
  }
  if (className) {
    node.className = className;
  }
  return node;
}

function recordings(project, host, busy, actions) {
  host.replaceChildren();
  if (!project.recordings.length) {
    host.append(element('p', '还没有项目录音。关联后使用悬浮窗录制，或导入已有录音。', 'hint'));
  }
  for (const item of project.recordings) {
    const row = element('div', undefined, 'recording');
    row.append(
      element('strong', item.originalName.replace(/^[a-f0-9-]{36}_/i, '')),
      element(
        'p',
        `${kinds[item.kind]} · ${labels[item.status] || item.status} · ${item.completed}/${item.total} 段`,
      ),
    );
    if (item.total) {
      const progress = element('progress');
      progress.max = item.total;
      progress.value = item.completed;
      progress.setAttribute('aria-label', '录音转写进度');
      row.append(progress);
    }
    if (item.error) {
      row.append(element('p', item.error, 'error'));
    }
    const open = element('button', '打开录音');
    open.addEventListener('click', () => actions.open(item.id));
    row.append(open);
    if (['failed', 'cancelled'].includes(item.status)) {
      const button = element('button', '继续处理');
      button.disabled = busy;
      button.addEventListener('click', () => actions.retry(item.id));
      row.append(button);
    }
    host.append(row);
  }
}

function notes(project, host) {
  host.replaceChildren();
  for (const note of [...project.notes].reverse()) {
    const row = element('div', undefined, 'note');
    row.id = 'note-' + note.id;
    const timing = Number.isFinite(note.start)
      ? ` · ${note.start.toFixed(1)}–${note.end.toFixed(1)} 秒`
      : '';
    row.append(
      element('small', `${kinds[note.kind]}${timing} · ${date.format(new Date(note.at))}`),
      element('p', note.text),
    );
    host.append(row);
  }
}

function documentText(draft, openSource, firstIndex = 0) {
  const body = element('pre', undefined, 'document-text');
  let offset = 0;
  for (const [index, source] of window.documentLinks(draft.content).entries()) {
    body.append(document.createTextNode(draft.content.slice(offset, source.start)));
    const link = element('a', source.text);
    link.href = source.url;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      openSource?.(firstIndex + index);
    });
    body.append(link);
    offset = source.end;
  }
  body.append(document.createTextNode(draft.content.slice(offset)));
  return body;
}

function documentSections(draft, openSource) {
  const heads = [
    ...draft.content.matchAll(/^## (客户沟通|内部讨论|来源待核对|人工参考（来源待核对）)\n/gm),
  ];
  if (!heads.length) {
    return documentText(draft, openSource);
  }
  const host = element('div', undefined, 'document-sections');
  const sourceKinds = { 客户沟通: 'customer', 内部讨论: 'internal' };
  let sourceIndex = 0;
  const append = (content, heading) => {
    const part = element('div', undefined, 'document-part');
    part.dataset.source = sourceKinds[heading] || 'reference';
    if (heading) {
      part.append(element('h4', heading));
    }
    part.append(documentText({ content }, openSource, sourceIndex));
    sourceIndex += window.documentLinks(content).length;
    host.append(part);
  };
  const prefix = draft.content.slice(0, heads[0].index).trim();
  if (prefix) {
    append(prefix);
  }
  for (const [index, head] of heads.entries()) {
    append(
      draft.content.slice(head.index + head[0].length, heads[index + 1]?.index).trim(),
      head[1],
    );
  }
  return host;
}

function documentVersion(draft, host, evidenceHost, openSource) {
  host.replaceChildren();
  evidenceHost.replaceChildren();
  if (!draft) {
    host.append(element('p', '会前调研成功会自动生成初稿；也可导入录音或填写已有方案。', 'hint'));
    return;
  }
  host.append(
    element('h3', draft.title),
    element('p', draft.summary, 'document-summary'),
    documentSections(draft, openSource),
  );
  for (const source of draft.evidence) {
    const link = element('a', '定位原文记录');
    link.href = '#note-' + source.noteId;
    link.addEventListener('click', (click) => {
      click.preventDefault();
      document.getElementById('note-' + source.noteId)?.scrollIntoView({ block: 'center' });
    });
    const kind = kinds[source.kind] || '旧版本来源未标注';
    evidenceHost.append(
      element('small', kind, 'evidence-kind'),
      link,
      element('blockquote', source.quote),
    );
  }
}

function renderGuidance(value, projectId, binding) {
  const $ = (id) => document.getElementById(id);
  const statuses = {
    connecting: '连接中',
    listening: '正在听取',
    paused: '已暂停',
    ended: '已结束',
    unavailable: '提示不可用',
  };
  if (!value || value.projectId !== projectId) {
    const enabled = binding?.projectId === projectId && binding.guidance;
    $('guideStatus').textContent = enabled ? '已开启 · 等待录音' : '尚未开启';
    $('guideHint').textContent = enabled
      ? '开始普通录音后，会结合项目文档与当前谈话给出沟通建议。'
      : '会前调研会自动生成初始文档；点击“开启通话提示”，开始录音后即可获得建议。';
    $('guideQuote').textContent = $('guideError').textContent = '';
    return;
  }
  $('guideStatus').textContent =
    `参考 V${value.documentVersion} · ${value.hintStatus === 'thinking' ? '正在生成建议' : statuses[value.status]}`;
  $('guideHint').textContent = value.hint || '正在听取当前音源，确认一句后给出建议。';
  $('guideQuote').textContent = value.quote ? '文档依据：' + value.quote : '';
  $('guideError').textContent =
    value.error ||
    (value.hintStatus === 'unavailable'
      ? '模型或文档依据暂不可用，录音继续。'
      : '建议需核对，不代表客户确认。');
}

window.PresalesView = { element, recordings, notes, documentVersion, renderGuidance };
