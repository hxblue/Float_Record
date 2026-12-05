'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const { parseHTML } = require('linkedom');

const { FakeClock } = require('./helpers/fake-clock.cjs');

function fixture() {
  const { window, document } = parseHTML('<p id="notice" hidden></p>');
  const clock = new FakeClock();
  vm.runInContext(
    fs.readFileSync(path.resolve(__dirname, '../renderer/project-notice.js'), 'utf8'),
    vm.createContext({ window, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout }),
  );
  const element = document.getElementById('notice');
  return { element, clock, notice: new window.ProjectNotice(element) };
}

test('an error replacing a success stays visible after the old expiry and until explicitly cleared', () => {
  const f = fixture();
  f.notice.show('项目已删除', { durationMs: 3000 });
  f.clock.advance(1000);
  f.notice.show('无法读取项目，请刷新重试。');
  f.clock.advance(60000);
  assert.equal(f.element.hidden, false);
  assert.equal(f.element.textContent, '无法读取项目，请刷新重试。');
  f.notice.show();
  assert.equal(f.element.hidden, true);
  assert.equal(f.element.textContent, '');
});

test('a newer success receives a full three seconds when it replaces another success', () => {
  const f = fixture();
  f.notice.show('第一个项目已删除', { durationMs: 3000 });
  f.clock.advance(2500);
  f.notice.show('第二个项目已删除', { durationMs: 3000 });
  f.clock.advance(2999);
  assert.equal(f.element.hidden, false);
  assert.equal(f.element.textContent, '第二个项目已删除');
  f.clock.advance(1);
  assert.equal(f.element.hidden, true);
});

test('clearing a success or disposing the page prevents its old timer from changing later messages', () => {
  const f = fixture();
  f.notice.show('项目已删除', { durationMs: 3000 });
  f.clock.advance(1000);
  f.notice.show();
  assert.equal(f.element.hidden, true);
  f.notice.show('服务不可用，请检查配置。');
  f.clock.advance(2000);
  assert.equal(f.element.hidden, false);
  f.notice.show('项目已删除', { durationMs: 3000 });
  f.notice.dispose();
  assert.equal(f.clock.timers.size, 0);
});
