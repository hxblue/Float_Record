'use strict';

const assert = require('node:assert/strict');

const dictation = require('./dictation.cjs');
const documentSections = require('./document-sections.cjs');
const guidanceSmoke = require('./guidance.cjs');
const inputSmoke = require('./input.cjs');
const presalesSmoke = require('./presales.cjs');
const projectDeletion = require('./project-deletion.cjs');
const researchSmoke = require('./research.cjs');
const servicesSmoke = require('./services.cjs');

async function run({
  input,
  session,
  tasks,
  probe,
  liveDictation,
  smoke,
  audioSmoke,
  presales,
  store,
  guidance,
}) {
  if (audioSmoke && process.argv.includes('--input-smoke')) {
    await inputSmoke.check({
      input,
      session,
      tasks,
      probe,
      liveDictation,
      captureCheck: smoke.captureCheck,
      waitFor: smoke.waitFor,
    });
    return;
  }
  await smoke.runSmoke();
  if (process.argv.includes('--sections-smoke')) {
    await documentSections.check({ session, presales, waitFor: smoke.waitFor });
  }
  if (process.argv.includes('--services-smoke')) {
    await servicesSmoke.check({ session, waitFor: smoke.waitFor });
  }
  if (process.argv.includes('--research-smoke')) {
    await researchSmoke.check({ session, presales, waitFor: smoke.waitFor });
  }
  if (audioSmoke && process.argv.includes('--guidance-smoke')) {
    await guidanceSmoke.check({ session, presales, guidance, waitFor: smoke.waitFor });
  }
  if (audioSmoke && process.argv.includes('--presales-smoke')) {
    await presalesSmoke.check({ session, presales, store, waitFor: smoke.waitFor });
  }
  if (audioSmoke) {
    await dictation.check({
      session,
      probe,
      store: () => tasks.store(),
      waitFor: smoke.waitFor,
      captureCheck: smoke.captureCheck,
    });
  }
  if (audioSmoke && process.argv.includes('--presales-smoke')) {
    const project = presales.store.read().projects[0];
    assert.equal(project.recordings.length, 1);
    assert.equal(project.notes.length, 1);
    presales.store.bind(null);
    console.log(
      'PRESALES_DICTATION_ISOLATION_OK: active project binding did not capture Codex task dictation.',
    );
    await projectDeletion.check({
      session,
      presales,
      waitFor: smoke.waitFor,
      captureCheck: smoke.captureCheck,
    });
  }
}

module.exports = { run };
