'use strict';

const api = window.floatDesktop;
const $ = (id) => document.getElementById(id);
const statuses = {
  connecting: '连接中',
  listening: '正在听取',
  paused: '已暂停',
  unavailable: '提示不可用',
  ended: '已结束',
};
function update(value) {
  if (!value || value.ok === false) {
    return;
  }
  $('document').textContent = `${value.projectName || ''} · 文档 V${value.documentVersion || ''}`;
  $('status').textContent =
    value.hintStatus === 'thinking' ? '正在生成建议' : statuses[value.status];
  $('hint').textContent = value.hint || '说完一句后，根据项目文档给出沟通建议。';
  $('quote').textContent = value.quote ? '文档依据：' + value.quote : '';
  $('error').textContent =
    value.error ||
    (value.hintStatus === 'unavailable'
      ? '模型或文档依据暂不可用，录音继续；此处保留最近有效建议。'
      : '建议需核对，不代表客户确认；浮层不抢焦点。');
}
const unsubscribe = api.onGuidance(update);
window.addEventListener('beforeunload', unsubscribe, { once: true });
api
  .guidanceState()
  .then(update)
  .catch(() => {
    $('error').textContent = '无法连接提示窗口。';
  });
