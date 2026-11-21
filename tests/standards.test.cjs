'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  FILE_LIMITS,
  countLines,
  hasReferencedTask,
  inspectFile,
} = require('../scripts/check-standards.cjs');

test('standards line counting handles final newline without adding a phantom line', () => {
  assert.equal(countLines('one\ntwo\n'), 2);
  assert.equal(countLines('one\ntwo'), 2);
  assert.equal(countLines(''), 0);
});

test('standards require TODO and FIXME references', () => {
  assert.equal(hasReferencedTask('TODO #42 split controller'), true);
  assert.equal(hasReferencedTask('FIXME FR-123 explain race'), true);
  assert.equal(hasReferencedTask('TODO https://example.test/task/1'), true);
  assert.equal(hasReferencedTask('TODO later'), false);

  const unresolvedTask = `${'/'}${'/'} ${'TO' + 'DO'} later\n`;
  const result = inspectFile('desktop/example.cjs', unresolvedTask);
  assert.match(result.errors.join('\n'), /缺少 issue/);
});

test('standards reject new oversized source files', () => {
  const content = `${'const value = 1;\n'.repeat(FILE_LIMITS.productionHard + 1)}`;
  const result = inspectFile('desktop/oversized.cjs', content);
  assert.match(result.errors.join('\n'), /硬上限/);
});

test('standards have no legacy filename escape hatch', () => {
  const content = 'void 0;\n'.repeat(FILE_LIMITS.productionHard + 1);
  assert.match(inspectFile('app.js', content).errors.join('\n'), /硬上限/);
});

test('standards keep raw IPC calls inside approved boundaries', () => {
  const rendererCall = ['ipcRenderer', ".invoke('float:unsafe');\n"].join('');
  const mainCall = ['ipcMain', ".handle('float:unsafe', handler);\n"].join('');
  const renderer = inspectFile('desktop/feature.cjs', rendererCall);
  const main = inspectFile('desktop/feature.cjs', mainCall);
  assert.match(renderer.errors.join('\n'), /preload/);
  assert.match(main.errors.join('\n'), /主进程 IPC/);
});

test('standards parse code instead of flagging examples inside strings', () => {
  const fixture = JSON.stringify("ipcMain.handle('example', handler); // TODO later") + ';\n';
  assert.deepEqual(inspectFile('tests/fixture.cjs', fixture).errors, []);
});

test('standards reject CRLF source and accept referenced multiline task comments', () => {
  assert.match(inspectFile('desktop/example.cjs', 'void 0;\r\n').errors.join('\n'), /LF/);
  assert.deepEqual(
    inspectFile('desktop/example.cjs', '/*\n * TODO FR-123 clarify ownership\n */\n').errors,
    [],
  );
});
