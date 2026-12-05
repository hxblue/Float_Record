'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const { dialog } = require('electron');

const { serviceStore } = require('../../desktop/service-settings.cjs');
const { answerReview } = require('./task-review.cjs');

async function until(run, expression, timeout = 18000) {
  const deadline = Date.now() + timeout;
  while (!(await run(expression))) {
    if (Date.now() >= deadline) {
      throw new Error(
        'Task panel timed out: ' +
          expression +
          ' / ' +
          (await run("ui('warning').textContent + ' ' + ui('searchStatus').textContent")),
      );
    }
    await delay(30);
  }
}

async function checkWarmPicker(run) {
  const measured = await run(`(() => {
    const api = target.api;
    let queries = 0;
    target.api = { taskThreads: (value) => { queries++; return api.taskThreads(value); } };
    try {
      const start = performance.now();
      for (let n = 0; n < 5; n++) {
        ui('existing').click();
        ui('existing').click();
        if (!ui('results').childElementCount) throw new Error('重新展开后会话未即时显示');
      }
      return { queries, elapsedMs: Math.round(performance.now() - start) };
    } finally {
      target.api = api;
    }
  })()`);
  assert.equal(measured.queries, 0);
  console.log(
    'TASK_WARM_PICKER_OK: five reopens, 0 additional queries, ' + measured.elapsedMs + ' ms.',
  );
}

async function verifyLive(run, captureResults) {
  await run("ui('existing').click()");
  await until(run, "ui('results').childElementCount > 0");
  const sample = await run("ui('results').firstChild.title");
  await checkWarmPicker(run);
  await captureResults();
  const [displayTitle, id] = sample.split('\n');
  const term = displayTitle.replace(/^未命名 · /, '').slice(0, 12);
  for (const query of [term, id]) {
    await run("ui('search').value=" + JSON.stringify(query) + "; ui('searchForm').requestSubmit()");
    await until(
      run,
      "Array.from(ui('results').children).some(el=>el.title.endsWith(" + JSON.stringify(id) + '))',
    );
  }
  await run("ui('results').firstChild.click()");
  assert.equal(await run("ui('targetId').textContent"), id);
  await until(run, "ui('saved').textContent==='已保存'");
  await run("ui('publish').click()");
  await answerReview('cancel', [id, '可能修改代码']);
  await until(run, 'actions.publishing === null');
  assert.equal(await run('lastActivity?.draftId === active.id'), false);
  console.log(
    'TASK_LIVE_LOOKUP_OK: title search and complete ID resolved to the same workspace thread.',
  );
}

function seedDrafts(root) {
  const dir = path.join(root, 'HJ Voice Agent');
  fs.mkdirSync(dir);
  const drafts = {
    [randomUUID()]: { body: '整理本周的录音笔记', time: Date.now() },
    [randomUUID()]: {
      body: '检查悬浮窗的提醒交互\n先整理现有方案，列出需要我确认的交互。',
      time: Date.now() - 1000,
    },
  };
  fs.writeFileSync(path.join(dir, 'drafts.json'), JSON.stringify({ drafts, last: null }));
}

async function checkActions(run, cwd) {
  const oldPicker = dialog.showOpenDialog;
  const secret = 'float-panel-' + randomUUID();
  const text = '请让 Codex 在最终消息中原样回复测试口令，全程无需调用工具。口令为 ' + secret;
  const root = path.join(cwd, '投递验证');
  fs.mkdirSync(root);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] });
  try {
    await run("ui('addDraft').click(); ui('workspace').click(); ui('browseWorkspace').click()");
    await until(run, "ui('workspacePath').textContent.endsWith('投递验证')");
    await run(
      "ui('existing').click(); ui('fresh').click(); ui('body').value=" +
        JSON.stringify(text) +
        ";ui('body').dispatchEvent(new Event('input'))",
    );
    await run("ui('organize').click()");
    await until(run, 'actions.organizing === null', 95000);
    assert.ok(
      await run(
        "!ui('warning').textContent && /回复|输出|返回/.test(active.body) && active.body.includes(" +
          JSON.stringify(secret) +
          ')',
      ),
    );
    await run("ui('publish').click()");
    await answerReview('cancel', ['新建只读会话']);
    await until(run, 'actions.publishing === null');
    assert.equal(await run('lastActivity?.draftId === active.id'), false);
    await run("ui('publish').click()");
    await answerReview('accept', ['新建只读会话']);
    await until(run, 'actions.publishing === null', 620000);
    assert.equal(await run("ui('runState').textContent"), '本轮已完成');
    assert.deepEqual((await run("ui('reply').textContent")).match(/float-panel-[0-9a-f-]{36}/g), [
      secret,
    ]);
    const sessionId = await run('lastActivity.session');
    await run(
      "ui('existing').click();ui('search').value=" +
        JSON.stringify(sessionId) +
        ";ui('searchForm').requestSubmit()",
    );
    await until(run, "ui('results').children.length === 1");
    await run(
      "ui('results').firstChild.click(); ui('body').value='请再回复一次上一轮的口令。';ui('body').dispatchEvent(new Event('input'));ui('publish').click()",
    );
    await answerReview('accept', [sessionId]);
    await until(run, 'actions.publishing === null', 620000);
    assert.equal(await run("ui('runState').textContent"), '本轮已完成');
    assert.deepEqual((await run("ui('reply').textContent")).match(/float-panel-[0-9a-f-]{36}/g), [
      secret,
    ]);
    assert.equal(await run('lastActivity.session'), sessionId);
    console.log(
      'TASK_ACTIONS_LIVE_OK: organized, canceled confirmation, new Codex turn, resumed same ID and verified both replies.',
    );
  } finally {
    dialog.showOpenDialog = oldPicker;
  }
}

async function checkDelete(run) {
  const count = await run('drafts.size');
  await run(
    "ui('addDraft').click(); ui('body').value='临时测试正文'; ui('body').dispatchEvent(new Event('input')); ui('renameDraft').click(); ui('draftName').value='已命名的草稿'; ui('renameForm').requestSubmit()",
  );
  const id = await run('active.id');
  await run('flush()');
  assert.equal(
    (await run('api.taskLibrary()')).drafts.find((x) => x.id === id).title,
    '已命名的草稿',
  );
  await run("ui('deleteDraft').click()");
  await answerReview('cancel', ['已命名的草稿']);
  await until(run, 'actions.deleting === null');
  assert.equal(await run('active.id'), id);
  assert.equal(await run("ui('body').value"), '临时测试正文');
  await run("ui('deleteDraft').click()");
  await answerReview('accept', ['已命名的草稿']);
  await until(run, 'actions.deleting === null');
  assert.equal(await run('selectedId === active.id'), true);
  assert.equal(await run('drafts.size'), count);
  assert.equal(
    (await run('api.taskLibrary()')).drafts.some((x) => x.id === id),
    false,
  );
}

async function checkWorkspaceReview(run, win, smoke, selected) {
  await run(
    "ui('workspace').click();ui('workspaceSearch').value=active.cwd;ui('workspaceSearch').dispatchEvent(new Event('input'))",
  );
  await until(run, "ui('workspaceRows').children.length > 0");
  await smoke.captureCheck(win, 'task-workspaces');
  await run(
    "Array.from(ui('workspaceRows').children).find(row=>target.workspaceKey(row.querySelector('small').textContent)===target.workspaceKey(active.cwd)).click()",
  );
  await run("ui('publish').click()");
  await answerReview('cancel', [selected.cwd, selected.body, '新建只读会话'], (modal) =>
    smoke.captureCheck(modal, 'task-publish-review'),
  );
  await until(run, 'actions.publishing === null');
}
async function browseWorkspace(run) {
  await run("ui('workspace').click();ui('browseWorkspace').click()");
}

async function checkOrganizer(run) {
  assert.equal(
    serviceStore().summary().hasModelKey,
    true,
    'Live organizer smoke requires app service settings in its explicitly selected test profile.',
  );
  const body = '嗯，麻烦值班同事吧，把标记 FLOAT-RELAY-DESKTOP-OK 记到值班日志啊。';
  await run(
    `ui('addDraft').click(); ui('body').value=${JSON.stringify(body)}; ui('body').dispatchEvent(new Event('input'))`,
  );
  await run("ui('organize').onclick()");
  const edited = await run("ui('body').value");
  assert.notEqual(edited, body, 'The desktop organizer did not return an edited draft.');
  assert.match(edited, /FLOAT-RELAY-DESKTOP-OK/);
  assert.equal(await run("ui('saved').textContent"), '已保存');
  console.log(
    'ORGANIZER_SMOKE_OK: desktop button saved an edited draft using app service settings.',
  );
}

async function checkTaskPanel(smoke) {
  const { session } = smoke;
  seedDrafts(session.smokeFiles);
  const float = (expression) => session.floating.webContents.executeJavaScript(expression);
  await float("document.getElementById('taskDrafts').dispatchEvent(new MouseEvent('click'))");
  await smoke.waitFor(() => session.tasks && !session.tasks.webContents.isLoading(), 'task window');
  const win = session.tasks;
  const run = (expression) => win.webContents.executeJavaScript(expression);
  await until(run, "document.getElementById('draftList')?.children.length===2");
  assert.equal((await float('window.floatDesktop.taskLibrary()')).ok, false);
  await checkDelete(run);
  await run("ui('draftList').lastChild.click()");
  assert.match(await run("ui('body').value"), /^检查悬浮窗/);
  const oldPicker = dialog.showOpenDialog;
  const cwd =
    process.env.FLOAT_RECORD_SMOKE_WORKSPACE || path.join(session.smokeFiles, '示例工作区');
  if (!process.env.FLOAT_RECORD_SMOKE_WORKSPACE) {
    fs.mkdirSync(cwd);
  }
  try {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [cwd] });
    await browseWorkspace(run);
    await until(run, "!ui('sessionChoice').disabled");
    if (process.env.FLOAT_RECORD_SMOKE_WORKSPACE) {
      await verifyLive(run, () => smoke.captureCheck(win, 'task-search'));
      await smoke.captureCheck(win, 'task-existing');
    }
    await run("ui('existing').click(); ui('fresh').click(); ui('save').click()");
    await until(run, "ui('saved').textContent==='已保存'");
    const selected = (await run('window.floatDesktop.taskLibrary()')).drafts[0];
    assert.equal(selected.target.kind, 'new');
    assert.equal(selected.cwd, cwd);
    await smoke.captureCheck(win, 'task-panel');
    await checkWorkspaceReview(run, win, smoke, selected);
    if (process.argv.includes('--live-active-queue')) {
      await require('./active-queue.cjs').checkActiveQueue(run, cwd, until);
      await run('select(drafts.get(' + JSON.stringify(selected.id) + '),true)');
    }
    if (process.argv.includes('--live-task-actions')) {
      await checkActions(run, session.smokeFiles);
      await run('select(drafts.get(' + JSON.stringify(selected.id) + '),true)');
    }
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.dirname(cwd)] });
    await browseWorkspace(run);
    await until(run, "ui('targetName').textContent==='尚未选择会话'");
    assert.equal(await run("ui('body').value"), selected.body);
    if (process.argv.includes('--live-organizer')) {
      await checkOrganizer(run);
    }
    await run("ui('closePanel').onclick()");
    await float(
      "document.getElementById('taskDrafts').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))",
    );
    await until(run, "!ui('draftPage').hidden");
    await run("ui('activityTab').click()");
    await until(run, "!ui('activityPage').hidden");
    assert.equal(session.tasks.id, win.id);
    // The unified entry visits drafts first; isolate the next new-draft dictation scenario.
    await run("ui('closePanel').onclick()");
  } finally {
    dialog.showOpenDialog = oldPicker;
  }
  console.log(
    'TASK_PANEL_SMOKE_OK: old draft, native picker boundary, saved target, workspace switch, keyboard and shared window.',
  );
}

module.exports = { checkTaskPanel };
