'use strict';

const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { screen } = require('electron');

async function clickCard(input, helper, action) {
  const card = input.popover.window;
  const local = await card.webContents.executeJavaScript(
    `(()=>{const b=document.querySelector('[data-action="${action}"]');if(b.hidden||b.disabled)throw Error('unavailable');
    const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
  );
  await card.webContents.executeJavaScript(
    'window.probeEdges=[];onpointerdown=onpointerup=onclick=e=>probeEdges.push([e.type,e.target.dataset.action,e.clientX,e.clientY]);void 0',
  );
  const bounds = card.getContentBounds();
  const point = screen.dipToScreenPoint({
    x: Math.round(bounds.x + local.x),
    y: Math.round(bounds.y + local.y),
  });
  helper.command(
    ['click-card', card.getNativeWindowHandle().readBigUInt64LE(), point.x, point.y].join(' '),
  );
  await delay(180);
  const edges = await card.webContents.executeJavaScript('window.probeEdges');
  assert.ok(
    edges.some((e) => e[0] === 'pointerup' && e[1] === action),
    JSON.stringify({ action, local, bounds, point, edges }),
  );
}

async function startSegment(helper, input, waitFor) {
  helper.command('press');
  await delay(70);
  helper.command('release');
  await waitFor(
    () => input.capture?.live && input.capture.anchor,
    'speech and native anchor',
    18000,
  );
  await delay(200);
}

async function checkMovedCaret({ start, input, helper, waitFor, run, tasks }) {
  const value = await run('box.focus();box.setSelectionRange(1,1);box.value');
  await start();
  await clickCard(input, helper, 'pause');
  await waitFor(() => input.capture?.stage === 'review', 'moved-caret review');
  const { id, raw } = input.capture;
  const before = tasks.library().drafts.length;
  await run('box.setSelectionRange(0,0);void 0');
  await clickCard(input, helper, 'insert');
  await waitFor(() => !input.capture, 'moved caret saved as a draft');
  assert.equal(tasks.library().drafts.length, before + 1);
  assert.equal(tasks.library().drafts.find((draft) => draft.id === id).body, raw);
  assert.deepEqual(await run('[box.value,window.enters]'), [value, 0]);
}

async function checkReview({
  input,
  helper,
  editor,
  tasks,
  waitFor,
  focus,
  shellFocus,
  captureCheck,
}) {
  const run = (code) => editor.webContents.executeJavaScript(code);
  const count = () => tasks.library().drafts.length;
  assert.equal(input.setEnding('review').ok, true);
  await focus(editor);
  await shellFocus(editor, helper, waitFor);
  await run(
    "box.value='A旧句B';box.setSelectionRange(1,3);const otherBox=document.createElement('textarea');document.body.append(otherBox);void 0",
  );
  const start = () => startSegment(helper, input, waitFor);
  const before = count();
  await start();
  await clickCard(input, helper, 'pause');
  await waitFor(() => input.capture?.stage === 'review', 'non-activating pause');
  assert.equal(
    await run('document.activeElement===box && box.selectionStart===1 && box.selectionEnd===3'),
    true,
  );
  await clickCard(input, helper, 'organize');
  await waitFor(() => input.capture?.viewEdited, 'edited preview', 90000);
  await captureCheck(input.popover.window, 'input-review');
  await clickCard(input, helper, 'organize');
  await waitFor(() => !input.capture.viewEdited, 'original preview');
  const first = input.capture.raw;
  await start();
  await delay(550);
  helper.command('press');
  helper.command('release');
  helper.command('press');
  helper.command('release');
  await waitFor(() => input.capture?.stage === 'review', 'resumed review');
  const raw = input.capture.raw;
  assert.ok(raw.startsWith(first + '\n') && raw.length > first.length + 1);
  await clickCard(input, helper, 'insert');
  await waitFor(() => !input.capture, 'review insertion');
  assert.equal(await run('box.value'), 'A' + raw.replace(/[\r\n]/g, ' ') + 'B');
  assert.equal(count(), before);
  await start();
  await clickCard(input, helper, 'pause');
  await waitFor(() => input.capture?.stage === 'review', 'second review');
  const savedId = input.capture.id;
  const savedText = input.capture.raw;
  await run('otherBox.focus();void 0');
  await waitFor(() => !input.capture, 'same-window focus loss');
  assert.equal(count(), before + 1);
  assert.equal(tasks.library().drafts.find((d) => d.id === savedId).body, savedText);
  assert.deepEqual(await run('[otherBox.value,window.enters]'), ['', 0]);
  await checkMovedCaret({ start, input, helper, waitFor, run, tasks });
  console.log(
    'INPUT_REVIEW_OK: native popup clicks preserved selection, resume and original preview, same-window switch saved one draft.',
  );
}
module.exports = { checkReview };
