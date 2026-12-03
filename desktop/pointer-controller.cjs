'use strict';

const { screen } = require('electron');

const geometry = require('./geometry.cjs');

class PointerController {
  constructor({ session }) {
    this.session = session;
  }

  moveFloating = (x, y) => {
    this.session.edgeShift = 0;
    // setPosition internally reuses GetBounds, which can enclose fractional
    // edges with an extra DIP. Never feed that rounded size into the next move.
    this.session.floating.setBounds(
      geometry.constrainToDisplays(
        {
          x,
          y,
          ...geometry.windowSize(
            this.session.snapshot.phase,
            this.session.snapshot.purpose,
            this.session.snapshot.inputAttached,
          ),
        },
        screen.getAllDisplays().map((display) => display.bounds),
      ),
      false,
    );
  };

  scheduleMouseTick = () => {
    clearTimeout(this.session.poll);
    this.session.poll = setTimeout(
      () => {
        this.mouseTick();
        this.scheduleMouseTick();
      },
      this.session.drag.active ? 8 : 16,
    );
  };

  setIgnoring = (value) => {
    if (
      !this.session.floating ||
      this.session.floating.isDestroyed() ||
      this.session.ignoring === value
    ) {
      return;
    }
    this.session.ignoring = value;
    this.session.floating.setIgnoreMouseEvents(value, { forward: true });
  };

  mouseTick = () => {
    if (!this.session.floating || this.session.floating.isDestroyed()) {
      return;
    }
    const cursor = screen.getCursorScreenPoint();
    if (this.session.drag.active) {
      this.session.drag.tick(cursor);
      this.setIgnoring(false);
      return;
    }
    const bounds = this.session.floating.getBounds();
    const hit = geometry.interactiveAt(
      { x: cursor.x - bounds.x - this.session.hubOffset, y: cursor.y - bounds.y },
      this.session.frame,
    );
    this.setIgnoring(!hit);
  };
}

module.exports = { PointerController };
