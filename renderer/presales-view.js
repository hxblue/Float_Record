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

function documentVersion(draft, host, evidenceHost) {
  host.replaceChildren();
  evidenceHost.replaceChildren();
  if (!draft) {
    host.append(element('p', '导入录音后生成文档，也可先填写已有文档作为初稿。', 'hint'));
    return;
  }
  host.append(
    element('h3', draft.title),
    element('p', draft.summary, 'document-summary'),
    element('pre', draft.content, 'document-text'),
  );
  for (const source of draft.evidence) {
    const link = element('a', '定位原文记录');
    link.href = '#note-' + source.noteId;
    link.addEventListener('click', (click) => {
      click.preventDefault();
      document.getElementById('note-' + source.noteId)?.scrollIntoView({ block: 'center' });
    });
    evidenceHost.append(link, element('blockquote', source.quote));
  }
}

window.PresalesView = { element, recordings, notes, documentVersion };
