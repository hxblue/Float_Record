'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { dialog } = require('electron');
const { withCodexServer } = require('../../desktop/codex-server.cjs');

async function checkActiveQueue(run, cwd, until) {
  const oldConfirm = dialog.showMessageBox;
  try {
    await withCodexServer(async (rpc) => {
      const { thread } = await rpc('thread/start', {
        cwd,
        sandbox: 'read-only',
        approvalPolicy: 'never',
        config: { model_reasoning_effort: 'low' },
      });
      await rpc('turn/start', {
        threadId: thread.id,
        input: [{ type: 'text', text: 'For this isolated delivery test, reply READY. No tools.' }],
      });
      const token = 'fr-active-' + randomUUID();
      await run(
        "ui('addDraft').click();ui('body').value=" +
          JSON.stringify('Reply with this exact marker in your final message. No tools: ' + token) +
          ";ui('body').dispatchEvent(new Event('input'));ui('existing').click();ui('search').value=" +
          JSON.stringify(thread.id) +
          ";ui('searchForm').requestSubmit()",
      );
      await until(run, "ui('results').childElementCount === 1");
      await run(
        "ui('results').firstChild.click();window.queueTimes={};api.onCommand(m=>{if(m.kind==='task-activity')window.queueTimes[m.last.status]??=Date.now()});void 0;",
      );
      let confirmed = false;
      dialog.showMessageBox = async (_window, options) => {
        assert.ok(options.detail.includes(thread.id));
        assert.ok(options.detail.includes('可能修改代码'));
        confirmed = true;
        return { response: 1 };
      };
      const start = Date.now();
      await run("ui('publish').click()");
      await until(run, 'actions.publishing === null', 630000);
      assert.ok(confirmed);
      const last = await run('lastActivity');
      assert.equal(last.status, '本轮已完成', last.reply);
      assert.equal(last.transport, 'queue');
      assert.equal(last.session, thread.id);
      assert.ok(last.reply.includes(token));
      assert.ok(last.queuedSubmissionId && last.turnId);
      const history = (await rpc('thread/read', { threadId: thread.id, includeTurns: true })).thread
        .turns;
      const matched = history.filter((turn) =>
        turn.items.some((item) => item.clientId === last.clientUserMessageId),
      );
      assert.equal(matched.length, 1);
      assert.equal(matched[0].id, last.turnId);
      const times = await run('window.queueTimes');
      console.log(
        'ACTIVE_QUEUE_LIVE_OK',
        JSON.stringify({
          confirmToAckMs: times['已排队'] - start,
          queueRpcMs: times['已排队'] - times['正在入队'],
          confirmToReplyMs: times['本轮已完成'] - start,
        }),
      );
    });
  } finally {
    dialog.showMessageBox = oldConfirm;
  }
}
module.exports = { checkActiveQueue };
