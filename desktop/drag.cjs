'use strict';

// All values are screen DIP. Never feed window-local client coordinates or
// per-monitor clamping back into a moving window: both introduce feedback.
function createDragController({
  readCursor,
  readBounds,
  move,
  onMoved,
  constrain = (bounds) => bounds,
}) {
  let active = null;
  function tick(cursor = readCursor()) {
    if (!active) {
      return false;
    }
    const dx = cursor.x - active.cursor.x,
      dy = cursor.y - active.cursor.y;
    if (!active.moved && Math.hypot(dx, dy) > 5) {
      active.moved = true;
      onMoved();
    }
    if (active.moved) {
      const { x, y } = constrain({
        ...active.bounds,
        x: Math.round(active.bounds.x + dx),
        y: Math.round(active.bounds.y + dy),
      });
      if (x !== active.last.x || y !== active.last.y) {
        move(x, y);
        active.last = { x, y };
      }
    }
    return active.moved;
  }
  return {
    begin() {
      if (active) {
        return;
      }
      const bounds = readBounds();
      active = { cursor: readCursor(), bounds, last: { x: bounds.x, y: bounds.y }, moved: false };
    },
    tick,
    end() {
      const moved = tick();
      active = null;
      return moved;
    },
    cancel() {
      active = null;
    },
    get active() {
      return active !== null;
    },
  };
}
module.exports = { createDragController };
