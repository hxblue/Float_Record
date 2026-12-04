'use strict';

{
  function node(tag, text, className) {
    const value = document.createElement(tag);
    if (text !== undefined) {
      value.textContent = text;
    }
    if (className) {
      value.className = className;
    }
    return value;
  }

  function inline(host, text) {
    let at = 0;
    for (const match of text.matchAll(/\*\*([^*]+)\*\*|`([^`]+)`/g)) {
      host.append(document.createTextNode(text.slice(at, match.index)));
      host.append(node(match[1] ? 'strong' : 'code', match[1] || match[2]));
      at = match.index + match[0].length;
    }
    host.append(document.createTextNode(text.slice(at)));
    return host;
  }

  function sourceRow(source, index, openSource) {
    const link = node('a', source.text);
    link.href = source.url;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      openSource?.(index);
    });
    const row = node('p', undefined, 'document-source-link');
    row.append(link);
    return row;
  }

  function sourceList(tag, start) {
    const list = node(tag);
    if (tag === 'ol') {
      list.setAttribute('start', start);
    }
    return list;
  }

  function render(content, openSource, firstIndex = 0) {
    const host = node('div', undefined, 'document-text');
    let paragraph = [];
    let list = null;
    let code = null;
    let sourceIndex = firstIndex;
    const flush = () => {
      if (paragraph.length) {
        host.append(inline(node('p'), paragraph.join('\n')));
        paragraph = [];
      }
      list = null;
    };
    for (const line of content.replace(/\r\n/g, '\n').split('\n')) {
      if (/^```/.test(line)) {
        flush();
        code = code ? null : node('pre', '', 'document-code');
        if (code) {
          host.append(code);
        }
      } else if (code) {
        code.textContent += line + '\n';
        if (window.documentLinks(line).length) {
          sourceIndex++;
        }
      } else {
        const heading = line.match(/^(#{1,6})\s+(.+)$/);
        const bullet = line.match(/^\s*(?:([-*])|(\d+)[.)])\s+(.+)$/);
        const source = window.documentLinks(line)[0];
        if (heading || source || !line.trim() || /^>/.test(line)) {
          flush();
          if (heading) {
            host.append(inline(node(heading[1].length <= 2 ? 'h4' : 'h5'), heading[2]));
          } else if (source) {
            host.append(sourceRow(source, sourceIndex++, openSource));
          } else if (/^>/.test(line)) {
            host.append(inline(node('blockquote'), line.replace(/^>\s?/, '')));
          }
        } else if (bullet) {
          const tag = bullet[1] ? 'ul' : 'ol';
          if (paragraph.length) {
            flush();
          }
          if (!list || list.localName !== tag) {
            list = sourceList(tag, bullet[2]);
            host.append(list);
          }
          list.append(inline(node('li'), bullet[3]));
        } else {
          list = null;
          paragraph.push(line);
        }
      }
    }
    flush();
    return host;
  }

  function state(project, busy) {
    const hasNotes = project.notes.length > 0;
    const error = project.documentError || '';
    const legacyEmpty =
      !hasNotes &&
      [
        '请先添加沟通记录；记录超过整理容量时请拆分项目，旧文档已保留。',
        '尚无沟通记录，录音或补充原文后再更新，当前文档已保留。',
      ].includes(error);
    const canUpdate = hasNotes && !busy;
    if (busy) {
      return {
        tone: 'info',
        title: '资料处理中',
        message: '完成后会生成新版本，当前文档仍可阅读。',
        canUpdate,
      };
    }
    if (error && !legacyEmpty) {
      return { tone: 'warning', title: '本次整理未完成', message: error, canUpdate };
    }
    if (!hasNotes) {
      return {
        tone: 'neutral',
        title: project.documents.length ? '会前资料已就绪' : '等待项目资料',
        message: '录音或补充沟通记录后，可继续更新项目文档。',
        canUpdate,
      };
    }
    return { tone: 'ready', title: '', message: '', canUpdate };
  }

  function feedback(project, busy) {
    const value = state(project, busy);
    const host = document.getElementById('documentError');
    host.replaceChildren(node('strong', value.title), node('p', value.message));
    host.dataset.tone = value.tone;
    host.hidden = value.tone === 'ready';
    const update = document.getElementById('updateDocument');
    update.disabled = !value.canUpdate;
    update.title = !project.notes.length ? '添加沟通记录后即可更新文档' : '';
  }

  window.DocumentReader = { render, state, feedback };
}
