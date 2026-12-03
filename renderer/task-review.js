'use strict';
window.reviewTask = (model) => {
  const el = (id) => document.getElementById(id);
  const publish = model.kind === 'publish';
  el('heading').textContent = publish ? '确认发布任务' : '删除这份草稿？';
  el('draftTitle').textContent = model.title;
  el('draftTitle').hidden = !model.title;
  el('delivery').hidden = !publish;
  el('deleteInfo').hidden = publish;
  if (publish) {
    el('permission').classList.toggle('readOnly', model.target.kind === 'new');
    el('cwd').textContent = model.cwd;
    el('thread').textContent = model.target.title || '新建会话';
    el('threadId').textContent = model.target.id || '';
    el('permission').textContent =
      model.target.kind === 'existing'
        ? '已打开的会话沿用原会话权限，可能修改代码。空闲会话以只读模式续接。'
        : '将在所选工作区新建只读会话。';
    el('preview').textContent = model.body;
  }
  el('accept').classList.toggle('danger', !publish);
  el('accept').textContent = publish ? '确认发布' : '删除草稿';
  el('cancel').textContent = publish ? '返回编辑' : '取消';
  el('cancel').focus();
  window.reviewAnswer = new Promise((resolve) => {
    el('cancel').onclick = () => resolve(false);
    el('accept').onclick = () => resolve(true);
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        resolve(false);
      }
    });
    el('accept').disabled = false;
  });
  return (
    el('reviewContent').offsetHeight +
    document.querySelector('header').offsetHeight +
    document.querySelector('footer').offsetHeight +
    24
  );
};
