'use strict';

const api = window.floatDesktop;
const byId = (id) => document.getElementById(id);
const buttons = [...document.querySelectorAll('button[data-action]')];
let currentId;
const labels = {
  connecting: '连接转写',
  recording: '正在听',
  paused: '已暂停',
  stopping: '正在收尾',
  settling: '正在收尾',
  review: '待填入',
  writing: '正在填入',
  organizing: '正在整理',
  done: '已完成',
};
api.onCommand((view) => {
  currentId = view.id;
  byId('stage').textContent = view.busy ? '正在整理' : labels[view.stage];
  byId('target').textContent = view.unavailable
    ? '目标不可确认 · 将存草稿'
    : view.target || '当前输入框';
  byId('body').textContent = view.body || '等待口述…';
  byId('hint').textContent =
    view.hint || (view.edited ? (view.viewEdited ? '整理稿' : '原话') : '');
  for (const button of buttons) {
    const action = button.dataset.action;
    button.hidden = action === 'pause' ? view.stage !== 'recording' : view.stage !== 'review';
    button.disabled =
      action === 'insert' ? Boolean(view.unavailable) : action === 'organize' && view.busy;
    if (action === 'organize') {
      button.textContent = view.edited ? (view.viewEdited ? '看原话' : '看整理稿') : '整理';
    }
  }
  if (view.stage === 'recording') {
    byId('body').scrollTop = byId('body').scrollHeight;
  }
});
let pressed;
document.addEventListener('pointerdown', (event) => {
  pressed = event.target;
});
document.addEventListener('pointercancel', () => {
  pressed = null;
});
document.addEventListener('pointerleave', () => {
  pressed = null;
});
for (const button of buttons) {
  const action = button.dataset.action;
  button.addEventListener('pointerup', (event) => {
    if (!event.isPrimary || event.button !== 0 || button.disabled || button.hidden) {
      return;
    }
    const down = pressed;
    pressed = null;
    if (!down || down === button) {
      api.inputAction({
        id: currentId,
        action,
        release: !down,
        x: event.clientX,
        y: event.clientY,
      });
    }
  });
  button.addEventListener('click', (event) => {
    if (event.detail === 0) {
      api.inputAction({ id: currentId, action });
    }
  });
}
