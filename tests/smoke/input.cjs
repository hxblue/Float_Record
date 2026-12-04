'use strict';

const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');

const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');

const { BrowserWindow } = require('electron');

const { buildHelper, InputHelper } = require('../../desktop/input-helper.cjs');

async function field(label) {
  const win = new BrowserWindow({
    width: 390,
    height: 160,
    show: false,
    alwaysOnTop: true,
    title: 'Float Record 输入测试',
  });
  await win.loadURL(
    'data:text/html;charset=utf-8,' +
      encodeURIComponent(
        '<title>' +
          label +
          '</title><textarea autofocus>AB</textarea>' +
          '<script>window.enters=0;onkeydown=e=>{if(e.key==="Enter")window.enters++}</script>',
      ),
  );
  return win;
}

async function focus(win) {
  win.show();
  win.moveTop();
  win.focus();
  win.webContents.focus();
  await win.webContents.executeJavaScript(
    "var box=document.querySelector('textarea');box.focus();box.setSelectionRange(1,1);void 0",
  );
  await delay(300);
}

async function shellFocus(editor, helper, waitFor) {
  helper.focused = false;
  helper.command('check-focus');
  await delay(150);
  if (!helper.focused) {
    // By title, as the same test process owns several top-level windows.
    await promisify(execFile)(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '(New-Object -ComObject WScript.Shell).AppActivate($env:FLOAT_TEST_EDITOR)',
      ],
      { windowsHide: true, env: { ...process.env, FLOAT_TEST_EDITOR: editor.getTitle() } },
    );
  }
  const poll = setInterval(() => helper.command('check-focus'), 120);
  try {
    await waitFor(() => helper.focused, 'focus the Float Record test editor', 45000);
  } finally {
    clearInterval(poll);
  }
}

async function runGesture({ editor, other, helper, session, probe, waitFor }, gesture) {
  await editor.webContents.executeJavaScript("document.querySelector('textarea').value='AB'");
  await focus(editor);
  await shellFocus(editor, helper, waitFor);
  // Windows activation can restore an older caret after focus() prepared it.
  // Establish and assert the insertion precondition after native focus settles.
  const selection = await editor.webContents.executeJavaScript(
    `box.focus();box.setSelectionRange(1,1);[document.activeElement===box,box.selectionStart,box.selectionEnd]`,
  );
  assert.deepEqual(selection, [true, 1, 1]);
  helper.command('press');
  if (gesture !== 'hold') {
    await delay(80);
    helper.command('release');
  }
  await waitFor(() => session.snapshot.phase === 'recording', 'input start ' + gesture, 12000);
  const segment = probe.segments.at(-1);
  await waitFor(() => segment.partial || segment.final, 'input transcript ' + gesture, 20000);
  await delay(650);
  if (gesture === 'switch') {
    await focus(other);
    await focus(editor);
  } else {
    if (gesture === 'latched') {
      helper.command('press');
      helper.command('release');
      helper.command('press');
    }
    helper.command('release');
  }
  await waitFor(() => session.snapshot.phase === 'idle', 'delivery ' + gesture, 100000);
  await delay(200);
}

async function checkConflict(input, session) {
  const exe = await buildHelper(path.join(session.smokeFiles, 'input-helper'));
  const holder = new InputHelper(exe, 'keyboard', () => {});
  try {
    // An existing owner on the test host is also a valid conflict.
    await holder.ready.catch(() => undefined);
    assert.equal((await input.configure('x2', false)).ok, true);
    input.helper.command('busy');
    assert.equal((await input.configure('keyboard', false)).ok, false);
    assert.equal(session.snapshot.inputMode, 'x2');
    assert.match(session.snapshot.inputError, /占用/);
  } finally {
    input.close();
    holder.close();
  }
}

async function probeHelper(session, editor, input) {
  const exe = await buildHelper(
    session.smokeFiles,
    path.join(__dirname, '../fixtures/InputProbe.cs'),
  );
  return new InputHelper(
    exe,
    editor.getNativeWindowHandle().readBigUInt64LE().toString(),
    (process, kind, id, details) => {
      if (kind === 'focused') {
        process.focused = true;
        return;
      }
      console.log('INPUT_EVENT:', kind);
      input.event(process, kind, id, details);
    },
  );
}

async function check({ input, session, tasks, probe, liveDictation, waitFor, captureCheck }) {
  await checkConflict(input, session);
  const editor = await field('Float Record 输入测试 ' + process.pid);
  const other = await field('Float Record 切窗测试 ' + process.pid);
  const helper = await probeHelper(session, editor, input);
  const read = (win) =>
    win.webContents.executeJavaScript("[document.querySelector('textarea').value,window.enters]");
  const before = tasks.library().drafts.length;
  const organized = [];
  const organize = tasks.actions.organize;
  input.helper = helper;
  try {
    await helper.ready;
    helper.command('enable');
    tasks.actions.organize = async (...args) => {
      const result = liveDictation ? await organize(...args) : { body: '中文\n输入' };
      organized.push(result.body);
      return result;
    };
    for (const gesture of ['hold', 'latched', 'switch']) {
      await runGesture({ editor, other, session, helper, probe, waitFor }, gesture);
      const [text, enters] = await read(editor);
      assert.equal(enters, 0);
      const switched = gesture === 'switch';
      assert.match(text, switched ? /^AB$/u : /^A.+B$/u);
      if (!liveDictation && !switched) {
        assert.equal(text, 'A中文 输入B');
      }
      assert.equal(tasks.library().drafts.length, before + Number(switched));
      assert.deepEqual(await read(other), ['AB', 0]);
    }
    assert.equal(organized.length, 2);
    await require('./input-review.cjs').checkReview({
      input,
      helper,
      editor,
      tasks,
      waitFor,
      focus,
      shellFocus,
      captureCheck,
    });
    assert.equal(session.snapshot.records.length, 0);
    console.log(
      'INPUT_SMOKE_OK: hold, double-click, caret insertion, zero Enter, switch-away-and-back and binding conflict.',
    );
  } catch (error) {
    console.error(
      'INPUT_NOTICE:',
      await session.floating.webContents.executeJavaScript(
        "document.getElementById('toast').textContent",
      ),
    );
    throw error;
  } finally {
    const done = once(helper.child, 'exit');
    input.close();
    if (helper.child.exitCode === null) {
      await done;
    }
    editor.destroy();
    other.destroy();
  }
}
module.exports = { check };
