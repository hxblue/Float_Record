'use strict';
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { BrowserWindow } = require('electron');
async function answerReview(button, words, capture) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const win = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith('/task-review.html'),
    );
    if (
      win &&
      !win.webContents.isLoading() &&
      (await win.webContents.executeJavaScript(
        "document.getElementById('accept')?.disabled === false",
      ))
    ) {
      const body = await win.webContents.executeJavaScript('document.body.innerText');
      for (const word of words) {
        assert.ok(body.includes(word), 'Missing review field: ' + word);
      }
      if (capture) {
        await capture(win);
      }
      await win.webContents.executeJavaScript(
        'document.getElementById(' + JSON.stringify(button) + ').click()',
      );
      return;
    }
    await delay(30);
  }
  throw new Error('Task review did not open');
}
module.exports = { answerReview };
