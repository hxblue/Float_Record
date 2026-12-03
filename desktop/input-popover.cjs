'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { screen } = require('electron');
const { CHANNELS } = require('../shared/contracts.js');

const entry = path.join(__dirname, '../renderer/input-popover.html');

function place(anchor, area) {
  const width = Math.min(392, area.width);
  const height = Math.min(184, area.height);
  const above = anchor.y - height - 6;
  const below = anchor.y + anchor.height + 6;
  let x = anchor.x;
  let y = above >= area.y ? above : below;
  if (above < area.y && below + height > area.y + area.height) {
    const right = anchor.x + anchor.width + 6;
    const left = anchor.x - width - 6;
    if (right + width <= area.x + area.width || left >= area.x) {
      x = right + width <= area.x + area.width ? right : left;
      y = anchor.y;
    }
  }
  return {
    x: Math.min(Math.max(area.x, x), area.x + area.width - width),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
    width,
    height,
  };
}

class InputPopover {
  constructor(session, transport) {
    Object.assign(this, { session, transport });
  }

  anchor(turn, [rect, label]) {
    const values = rect?.split(',').map(Number);
    if (values?.length === 4 && values.every(Number.isFinite) && values[2] > 0 && values[3] > 0) {
      const [x, y, w, h] = values;
      const point = screen.screenToDipPoint({ x, y });
      const display = screen.getDisplayNearestPoint(point);
      turn.anchor = {
        ...point,
        width: Math.ceil(w / display.scaleFactor),
        height: Math.ceil(h / display.scaleFactor),
      };
    }
    turn.targetName = label ? Buffer.from(label, 'base64').toString('utf8').slice(0, 64) : '';
    this.update(turn);
  }

  bounds(turn) {
    const anchor = turn.anchor || this.session.floating.getBounds();
    return place(anchor, screen.getDisplayMatching(anchor).workArea);
  }

  update(turn) {
    this.turn = turn;
    if (!this.window) {
      const win = this.transport.baseWindow('input', this.bounds(turn));
      this.window = win;
      // Windows may eat the first left-down on a non-activating window, leaving Chromium only the up edge.
      win.hookWindowMessage(0x0021, (_owner, info) => {
        if (info.readUInt16LE(2) === 0x0201 && this.turn) {
          const point = screen.getCursorScreenPoint();
          const bounds = win.getContentBounds();
          this.press = { id: this.turn.id, x: point.x - bounds.x, y: point.y - bounds.y };
        }
      });
      win.webContents.once('render-process-gone', () => {
        this.turn?.interrupt();
        if (!win.isDestroyed()) {
          win.destroy();
        }
      });
      win.on('closed', () => {
        this.window = null;
        this.ready = false;
      });
      win
        .loadFile(entry)
        .then(() => {
          this.ready = true;
          if (this.turn) {
            this.update(this.turn);
          }
        })
        .catch(() => {
          this.turn?.interrupt();
          win.destroy();
        });
    }
    if (!this.ready) {
      return;
    }
    if (this.positioned !== turn || this.anchorBounds !== turn.anchor) {
      this.window.setBounds(this.bounds(turn));
      this.positioned = turn;
      this.anchorBounds = turn.anchor;
    }
    this.transport.send(this.window, CHANNELS.command, {
      id: turn.id,
      stage: turn.stage,
      body: turn.body,
      edited: Boolean(turn.edited),
      viewEdited: turn.viewEdited,
      busy: Boolean(turn.editRequest),
      unavailable: turn.unavailable || turn.lost,
      target: turn.targetName,
      hint: turn.hint,
    });
    if (!this.window.isVisible()) {
      this.window.showInactive();
      if (!this.window.isAlwaysOnTop()) {
        this.window.setAlwaysOnTop(true, 'pop-up-menu');
      }
      this.window.moveTop();
    }
  }

  handle = (event, value) => {
    const contents = this.window?.webContents;
    if (
      !contents ||
      event.sender !== contents ||
      event.senderFrame !== contents.mainFrame ||
      event.senderFrame.url !== pathToFileURL(entry).href ||
      !this.turn ||
      this.turn.id !== value?.id
    ) {
      return false;
    }
    if (value.release) {
      const p = this.press;
      if (p?.id !== value.id || Math.abs(p.x - value.x) > 5 || Math.abs(p.y - value.y) > 5) {
        return false;
      }
    }
    this.press = null;
    return this.turn.action(value.action);
  };

  hide() {
    this.turn = null;
    this.positioned = null;
    this.press = null;
    this.window?.hide();
  }
}

module.exports = { InputPopover, place };
