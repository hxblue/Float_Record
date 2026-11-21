'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const { createDragController } = require('../desktop/drag.cjs');

function rig(origin = { x: 100, y: 100 }) {
  let cursor = { x: 160, y: 170 },
    moved = 0;
  const positions = [];
  const controller = createDragController({
    readCursor: () => cursor,
    readBounds: () => ({ ...origin, width: 184, height: 162 }),
    move: (x, y) => positions.push({ x, y }),
    onMoved: () => moved++,
  });
  return {
    controller,
    positions,
    set: (point) => {
      cursor = point;
    },
    moved: () => moved,
  };
}
test('all directions use an immutable screen anchor, without reverse movement or stationary writes', () => {
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, 1],
  ]) {
    const r = rig();
    r.controller.begin();
    r.set({ x: 162, y: 172 });
    r.controller.tick();
    assert.equal(r.positions.length, 0);
    for (let n = 6; n < 400; n++) {
      r.set({ x: 160 + dx * n, y: 170 + dy * n });
      r.controller.tick();
      assert.deepEqual(r.positions.at(-1), { x: 100 + dx * n, y: 100 + dy * n });
    }
    const count = r.positions.length;
    for (let n = 0; n < 500; n++) {
      r.controller.tick();
    }
    assert.equal(r.positions.length, count);
    assert.equal(r.moved(), 1);
  }
});
test('negative monitor coordinates and edge crossing never clamp the leading right or bottom edge', () => {
  const r = rig({ x: -200, y: -150 });
  r.controller.begin();
  r.set({ x: 460, y: 470 });
  r.controller.tick();
  assert.deepEqual(r.positions.at(-1), { x: 100, y: 150 });
  r.set({ x: 100, y: 100 });
  r.controller.tick();
  assert.deepEqual(r.positions.at(-1), { x: -260, y: -220 });
});
test('release samples the last cursor movement and cancel ends movement', () => {
  const r = rig();
  r.controller.begin();
  r.set({ x: 200, y: 220 });
  assert.equal(r.controller.end(), true);
  assert.deepEqual(r.positions.at(-1), { x: 140, y: 150 });
  r.controller.begin();
  r.controller.cancel();
  r.set({ x: 400, y: 400 });
  r.controller.tick();
  assert.equal(r.positions.length, 1);
  assert.equal(r.controller.active, false);
});

test('clamping to the desktop perimeter happens before deduplication', () => {
  const { constrainToDisplays } = require('../desktop/geometry.cjs');
  let cursor = { x: 100, y: 100 };
  const moves = [];
  const drag = createDragController({
    readCursor: () => cursor,
    readBounds: () => ({ x: 0, y: 0, width: 184, height: 162 }),
    move: (x, y) => moves.push({ x, y }),
    onMoved: () => {},
    constrain: (bounds) => constrainToDisplays(bounds, [{ x: 0, y: 0, width: 1000, height: 800 }]),
  });
  drag.begin();
  cursor = { x: 2000, y: 2000 };
  drag.tick();
  assert.deepEqual(moves, [{ x: 816, y: 638 }]);
  for (let index = 0; index < 100; index++) {
    cursor = { x: 2000 + index, y: 2000 + index };
    drag.tick();
  }
  assert.equal(moves.length, 1);
});
