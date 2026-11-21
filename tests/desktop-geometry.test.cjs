'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  HUB,
  SIZE,
  constrain,
  interactiveAt,
  settingsBounds,
  windowSize,
} = require('../desktop/geometry.cjs');

const fromSVG = (x, y) => ({ x: HUB.x + x * HUB.scale, y: HUB.y + y * HUB.scale });

test('native window remains small and only recording phases expand the surface', () => {
  for (const phase of ['idle', 'starting']) {
    assert.deepEqual(windowSize(phase), { width: 184, height: 162 });
  }
  for (const phase of ['recording', 'paused', 'stopping']) {
    assert.deepEqual(windowSize(phase), { width: 386, height: 162 });
  }
  assert.ok(SIZE.idle.width >= HUB.x + 144 + 24);
  assert.ok(SIZE.expanded.width >= HUB.x + 144 + 226);
});

test('the whole hexagonal glass is interactive; corners and recording panel pass through', () => {
  assert.equal(interactiveAt(fromSVG(80, 88)), true);
  for (const point of [
    [18, 70],
    [140, 70],
    [18, 110],
    [140, 110],
  ]) {
    assert.equal(interactiveAt(fromSVG(...point)), true);
  }
  for (const point of [
    [80, 20],
    [80, 35],
    [35, 88],
    [80, 152],
    [80, 165],
  ]) {
    assert.equal(interactiveAt(fromSVG(...point)), true);
  }
  for (const point of [
    [0, 0],
    [80, 4],
    [5, 88],
    [155, 88],
    [80, 172],
  ]) {
    assert.equal(interactiveAt(fromSVG(...point)), false);
  }
  assert.equal(interactiveAt({ x: 240, y: 70 }), false);
});

test('native bounds move across monitors with negative DIP coordinates and stay in the current work area', () => {
  const area = { x: -1920, y: -200, width: 1920, height: 1080 };
  assert.deepEqual(constrain({ x: -900, y: 100, width: 184, height: 162 }, area), {
    x: -900,
    y: 100,
    width: 184,
    height: 162,
  });
  assert.deepEqual(constrain({ x: 100, y: 900, width: 386, height: 162 }, area), {
    x: -386,
    y: 718,
    width: 386,
    height: 162,
  });
});

test('independent settings are placed beside the float and stay within small or secondary screens', () => {
  const area = { x: 0, y: 0, width: 1200, height: 800 };
  const bounds = settingsBounds({ x: 1000, y: 600, width: 184, height: 162 }, area);
  assert.deepEqual(bounds, { x: 658, y: 180, width: 326, height: 620 });
  const small = settingsBounds(
    { x: 10, y: 10, width: 184, height: 162 },
    { x: 0, y: 0, width: 300, height: 400 },
  );
  assert.deepEqual(small, { x: 0, y: 0, width: 300, height: 400 });
});

test('removed ring extensions do not intercept outside the fixed hexagon', () => {
  assert.equal(interactiveAt(fromSVG(160, 65), { upper: true }), false);
});
test('display union permits an internal seam and clamps only its external perimeter', () => {
  const { constrainToDisplays, coveredByDisplays } = require('../desktop/geometry.cjs');
  const displays = [
    { x: -1200, y: 0, width: 1200, height: 900 },
    { x: 0, y: 0, width: 1920, height: 1080 },
  ];
  const at = (x, y) => ({ x, y, width: 184, height: 162 });
  assert.deepEqual(constrainToDisplays(at(-90, 100), displays), at(-90, 100));
  assert.deepEqual(constrainToDisplays(at(1900, 1000), displays), at(1736, 918));
  assert.deepEqual(constrainToDisplays(at(-1400, -50), displays), at(-1200, 0));
  const gap = [
    { x: 0, y: 0, width: 1000, height: 700 },
    { x: 1000, y: 300, width: 1000, height: 700 },
  ];
  assert.equal(coveredByDisplays(at(950, 100), gap), false);
  const fit = constrainToDisplays(at(950, 100), gap);
  assert.equal(coveredByDisplays(fit, gap), true);
  assert.deepEqual(constrainToDisplays(at(950, 350), gap), at(950, 350));
});
