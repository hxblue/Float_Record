'use strict';

const HUB = { x: 8, y: 8, width: 132, height: 145.2, scale: 0.825 };
const SIZE = { idle: { width: 184, height: 162 }, expanded: { width: 386, height: 162 } };

function inside(point, vertices) {
  let result = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const [ax, ay] = vertices[i],
      [bx, by] = vertices[j];
    const cross = (point.x - ax) * (by - ay) - (point.y - ay) * (bx - ax);
    if (
      Math.abs(cross) < 0.01 &&
      point.x >= Math.min(ax, bx) &&
      point.x <= Math.max(ax, bx) &&
      point.y >= Math.min(ay, by) &&
      point.y <= Math.max(ay, by)
    ) {
      return true;
    }
    if (ay > point.y !== by > point.y && point.x < ((bx - ax) * (point.y - ay)) / (by - ay) + ax) {
      result = !result;
    }
  }
  return result;
}

function interactiveAt(point) {
  const local = { x: (point.x - HUB.x) / HUB.scale, y: (point.y - HUB.y) / HUB.scale };
  if (
    inside(local, [
      [80, 8],
      [149.282, 48],
      [149.282, 128],
      [80, 168],
      [10.718, 128],
      [10.718, 48],
    ])
  ) {
    return true;
  }
  return false;
}

function windowSize(phase, purpose, inputAttached = false) {
  if (inputAttached) {
    return SIZE.idle;
  }
  if (purpose === 'dictation' && phase !== 'idle') {
    return { width: SIZE.idle.width + 268, height: SIZE.idle.height };
  }
  return ['recording', 'paused', 'stopping'].includes(phase) ? SIZE.expanded : SIZE.idle;
}

function constrain(bounds, workArea) {
  return {
    ...bounds,
    x: Math.round(
      Math.max(workArea.x, Math.min(bounds.x, workArea.x + workArea.width - bounds.width)),
    ),
    y: Math.round(
      Math.max(workArea.y, Math.min(bounds.y, workArea.y + workArea.height - bounds.height)),
    ),
  };
}

// A rectangle must be covered by the union of actual display rectangles, not
// merely their bounding box (which may contain a hole in staggered layouts).
function coveredByDisplays(rect, displays) {
  const xs = [
    ...new Set([
      rect.x,
      rect.x + rect.width,
      ...displays
        .flatMap((d) => [d.x, d.x + d.width])
        .filter((x) => x > rect.x && x < rect.x + rect.width),
    ]),
  ].sort((a, b) => a - b);
  for (let i = 0; i < xs.length - 1; i++) {
    const x = (xs[i] + xs[i + 1]) / 2;
    const intervals = displays
      .filter((d) => x >= d.x && x < d.x + d.width)
      .map((d) => [d.y, d.y + d.height])
      .sort((a, b) => a[0] - b[0]);
    let end = rect.y;
    for (const [start, stop] of intervals) {
      if (start > end) {
        break;
      }
      end = Math.max(end, stop);
    }
    if (end < rect.y + rect.height) {
      return false;
    }
  }
  return true;
}
function constrainToDisplays(bounds, displays) {
  if (!displays.length || coveredByDisplays(bounds, displays)) {
    return bounds;
  }
  const xs = [
    ...new Set([
      bounds.x,
      ...displays.flatMap((d) => [
        d.x,
        d.x + d.width - bounds.width,
        d.x - bounds.width,
        d.x + d.width,
      ]),
    ]),
  ];
  const ys = [
    ...new Set([
      bounds.y,
      ...displays.flatMap((d) => [
        d.y,
        d.y + d.height - bounds.height,
        d.y - bounds.height,
        d.y + d.height,
      ]),
    ]),
  ];
  let best = null,
    distance = Infinity;
  for (const x of xs) {
    for (const y of ys) {
      const target = { ...bounds, x: Math.round(x), y: Math.round(y) };
      const delta = (target.x - bounds.x) ** 2 + (target.y - bounds.y) ** 2;
      if (delta < distance && coveredByDisplays(target, displays)) {
        best = target;
        distance = delta;
      }
    }
  }
  return best || constrain(bounds, displays[0]);
}

function settingsBounds(floatBounds, workArea) {
  const width = Math.min(326, workArea.width),
    height = Math.min(620, workArea.height);
  let x = floatBounds.x + floatBounds.width + 16;
  if (x + width > workArea.x + workArea.width) {
    x = floatBounds.x - width - 16;
  }
  return constrain({ x, y: floatBounds.y, width, height }, workArea);
}

module.exports = {
  constrainToDisplays,
  coveredByDisplays,
  HUB,
  SIZE,
  interactiveAt,
  windowSize,
  constrain,
  settingsBounds,
};
