'use strict';

const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

const { streamAsr } = require('../../desktop/stream-asr.cjs');

function createProbe(live) {
  const segments = [];
  function connect(report) {
    const counts = { frames: 0, final: '', partial: '' };
    segments.push(counts);
    const submit = (update) => {
      Object.assign(counts, update);
      report(update);
    };
    const service = live ? streamAsr(submit) : null;
    const label = '第' + segments.length + '段任务口述';
    return {
      ready: service?.ready || Promise.resolve(),
      push(bytes) {
        counts.frames++;
        if (service) {
          service.push(bytes);
        } else if (counts.frames === 2) {
          submit({ partial: label, final: '' });
        }
      },
      async finish() {
        const final = service ? await service.finish() : label;
        counts.final = final;
        return final;
      },
      cancel() {
        service?.cancel();
      },
    };
  }
  return { segments, connect };
}

async function checkBinding({ session, store, waitFor, captureCheck }, press) {
  const panel = (code) => session.tasks.webContents.executeJavaScript(code);
  const rows = () => store().library().drafts;
  await press('taskDrafts');
  await panel("ui('draftList').lastChild.click()");
  const selected = await panel('({...active})');
  const before = rows().length;
  await press('taskDictate');
  await waitFor(() => session.snapshot.phase === 'recording', 'bound speech');
  for (let i = 0; i < 60 && !(await panel("ui('body').value.includes('第3段任务口述')")); i++) {
    await delay(50);
  }
  assert.equal(await panel("ui('body').value"), selected.body + '\n第3段任务口述');
  await captureCheck(session.tasks, 'task-dictation');
  await panel("ui('addDraft').click()");
  const freshId = await panel('active.id');
  await press('taskDictate');
  await waitFor(() => session.snapshot.phase === 'idle', 'bound save');
  assert.equal(
    rows().find((draft) => draft.id === selected.id).body,
    selected.body + '\n第3段任务口述',
  );
  assert.equal(await panel("ui('body').value"), '');
  await press('taskDictate');
  await waitFor(() => session.snapshot.phase === 'recording', 'fresh draft');
  await panel("ui('closePanel').onclick()");
  await press('taskDictate');
  await waitFor(() => session.snapshot.phase === 'idle', 'fresh save');
  assert.equal(rows().find((draft) => draft.id === freshId).body, '第4段任务口述');
  assert.equal(rows().length, before + 1);
  await press('taskDictate');
  await waitFor(() => session.snapshot.phase === 'recording', 'hidden panel');
  await press('taskDictate');
  await waitFor(() => session.snapshot.phase === 'idle', 'hidden save');
  assert.equal(rows().length, before + 2);
  assert.equal(rows().find((draft) => draft.id === freshId).body, '第4段任务口述');
  console.log(
    'DRAFT_BINDING_OK: live editor, switch during speech, explicit blank and hidden panel.',
  );
}

async function check({ session, probe, store, waitFor, captureCheck }) {
  assert.equal(probe.segments.length, 0, 'ordinary meeting capture sent audio to ASR');
  const run = (code) => session.floating.webContents.executeJavaScript(code);
  const press = (id) =>
    run(
      'document.getElementById(' +
        JSON.stringify(id) +
        ").dispatchEvent(new MouseEvent('click',{bubbles:true}));void 0",
    );
  await run(
    "window.floatDesktop.savePreferences({source:'system',autoOpen:false,outputFormat:'webm'})",
  );
  const start = session.floating.getBounds();
  const previous = session.snapshot.records.length;
  await run(
    '(()=>{window.micAcquisitions=0;const media=navigator.mediaDevices;const get=media.getUserMedia.bind(media);media.getUserMedia=opts=>{window.micAcquisitions++;return get(opts);};})()',
  );
  if (session.visualDirectory) {
    await delay(2900);
  }
  await run(
    "document.getElementById('taskDictate').dispatchEvent(new Event('pointerenter'));void 0",
  );
  await captureCheck(session.floating, 'dictation-preview');
  await run(
    "document.getElementById('taskDictate').dispatchEvent(new Event('pointerleave'));void 0",
  );
  await press('taskDictate');
  await waitFor(() => session.snapshot.phase === 'recording', 'dictation recording', 22000);
  await waitFor(
    () => (probe.segments[0].partial + probe.segments[0].final).length >= 6,
    'first subtitle',
    16000,
  );
  const geometry = await run(
    "(()=>{const hub=document.querySelector('.hex-hub').getBoundingClientRect(),panel=document.querySelector('#recordingPanel').getBoundingClientRect();return {left:panel.left,right:panel.right,hub:hub.left,text:document.querySelector('#dictationText').textContent};})()",
  );
  assert.ok(geometry.left >= 0 && geometry.right < geometry.hub);
  assert.ok(geometry.text);
  await captureCheck(session.floating, 'dictation-live');
  await press('openSettings');
  await waitFor(() => session.snapshot.phase === 'paused', 'pause dictation');
  const before = probe.segments[0].frames;
  await delay(800);
  assert.equal(probe.segments[0].frames, before);
  await press('closeFloat');
  await waitFor(() => session.snapshot.phase === 'recording', 'resume dictation', 22000);
  await waitFor(() => probe.segments[1].partial || probe.segments[1].final, 'next subtitle', 16000);
  await press('taskDictate');
  await waitFor(() => session.snapshot.phase === 'idle', 'finish dictation', 20000);
  assert.equal(session.snapshot.records.length, previous + 1);
  assert.equal(session.snapshot.source, 'system');
  assert.equal(await run('window.micAcquisitions'), 1);
  const text = probe.segments.map((segment) => segment.final).join('');
  assert.ok(text);
  assert.ok(
    store()
      .library()
      .drafts.some((draft) => draft.body === text),
  );
  assert.ok(Math.abs(session.floating.getBounds().x - start.x) <= 1, 'original anchor restored');
  if (!process.argv.includes('--live-dictation')) {
    await checkBinding({ session, store, waitFor, captureCheck }, press);
  }
  console.log(
    'DICTATION_SMOKE_OK: two segments, no pause frames, left caption, saved transcript and local recording.',
  );
}

module.exports = { check, createProbe };
