'use strict';

const path = require('node:path');
const { BrowserWindow, screen } = require('electron');

const { constrain } = require('./geometry.cjs');

function fitReview(win, owner, area, contentHeight) {
  const width = win.getBounds().width;
  const height = Math.min(contentHeight, area.height);
  const x = owner.x + (owner.width - width) / 2;
  const y = owner.y + (owner.height - height) / 2;
  win.setBounds(constrain({ x, y, width, height }, area));
}

// Only the isolated modal returns a decision. Hiding its owner or closing the modal cancels it.
async function reviewTask(parent, model, hidden) {
  if (parent.getChildWindows().length) {
    return false;
  }
  const owner = parent.getBounds();
  const area = screen.getDisplayMatching(owner).workArea;
  const win = new BrowserWindow({
    parent,
    modal: true,
    frame: false,
    show: false,
    resizable: false,
    skipTaskbar: true,
    width: Math.min(480, area.width),
    height: Math.min(model.kind === 'publish' ? 504 : 245, area.height),
    title: model.kind === 'publish' ? '确认发布任务' : '删除草稿',
    backgroundColor: '#fffefa',
    autoHideMenuBar: true,
    alwaysOnTop: true,
    webPreferences: {
      backgroundThrottling: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const dismiss = () => {
    if (!win.isDestroyed()) {
      win.destroy();
    }
  };
  parent.once('hide', dismiss);
  parent.once('minimize', dismiss);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.once('render-process-gone', dismiss);
  const canceled = new Promise((resolve) => {
    win.once('closed', () => resolve(false));
  });
  async function present() {
    await win.loadFile(path.join(__dirname, '../renderer/task-review.html'));
    if (win.isDestroyed()) {
      return false;
    }
    // Serialize as a JS value; the static page inserts user data only through textContent.
    const contentHeight = await win.webContents.executeJavaScript(
      'window.reviewTask(' + JSON.stringify(model) + ')',
    );
    if (win.isDestroyed()) {
      return false;
    }
    fitReview(win, owner, area, contentHeight);
    if (!hidden) {
      win.show();
    }
    return (await win.webContents.executeJavaScript('window.reviewAnswer')) === true;
  }
  try {
    return await Promise.race([present(), canceled]);
  } finally {
    parent.removeListener('hide', dismiss);
    parent.removeListener('minimize', dismiss);
    dismiss();
  }
}
module.exports = { reviewTask };
