'use strict';

const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

const { codexEnvironment, codexExecutable } = require('./codex-server.cjs');
const { UUID } = require('./task-drafts.cjs');

function receiptError(state, exit, signal) {
  const terminal = state.stderr.trimEnd().split(/\r?\n/).at(-1) || '';
  const conflict =
    /^Error: thread\/resume: (?:thread\/resume failed: )?thread ([\da-f-]+) already has an active writer(?: \(code -?\d+\))?$/i.exec(
      terminal,
    );
  if (
    exit === 1 &&
    !state.session &&
    !state.sawTurn &&
    conflict &&
    conflict[1].toLowerCase() === state.targetId?.toLowerCase()
  ) {
    return Object.assign(
      new Error(
        '未投递：目标会话正由另一个 Codex 进程持有。可在原会话继续，或等它释放后再发布。草稿已保存。',
      ),
      { code: 'THREAD_BUSY' },
    );
  }
  if (state.failure) {
    return new Error(state.failure);
  }
  const missing = [];
  if (!state.session) {
    missing.push('会话启动事件');
  }
  if (!state.complete) {
    missing.push('轮次完成事件');
  }
  if (!state.reply?.trim()) {
    missing.push('最终回复');
  }
  if (exit === 0 && !signal && !missing.length) {
    return null;
  }
  const cause = exit === null ? '进程中断 ' + (signal || '') : '退出码 ' + exit;
  return new Error(
    ['Codex ' + cause, missing.length && '缺少' + missing.join('、'), '请在目标会话核对执行结果']
      .filter(Boolean)
      .join('，'),
  );
}

function acceptEvent(state, event, report) {
  if (event.type === 'thread.started') {
    const session = event.thread_id;
    state.session = session;
    if (!UUID.test(session) || (state.targetId && state.targetId !== session)) {
      throw new Error('Codex 回报的会话 ID 与目标不符');
    }
    report(session);
  }
  if (/^(turn|item)\./.test(event.type)) {
    state.sawTurn = true;
  }
  if (event.type === 'item.completed' && event.item?.type === 'agent_message') {
    state.reply = typeof event.item.text === 'string' ? event.item.text : '';
  }
  if (event.type === 'turn.failed') {
    state.failure = event.error?.message || 'Codex 执行失败';
  }
  if (event.type === 'turn.completed') {
    state.complete = true;
  }
}

function dispatch(draft, report, launch = spawn) {
  const targetId = draft.target.kind === 'existing' ? draft.target.id : null;
  const args = [
    'exec',
    '--sandbox',
    'read-only',
    ...(targetId ? ['resume'] : []),
    '--skip-git-repo-check',
    '--json',
    ...(targetId ? [targetId] : []),
    '-',
  ];
  const exe = codexExecutable();
  const env = codexEnvironment();
  delete env.DASHSCOPE_API_KEY;
  delete env.DEEPSEEK_API_KEY;
  const child = launch(exe, args, { cwd: draft.cwd, env, windowsHide: true, shell: false });
  return new Promise((resolve, reject) => {
    const state = {
      targetId,
      session: '',
      reply: '',
      failure: '',
      complete: false,
      sawTurn: false,
      stderr: '',
    };
    const timer = setTimeout(() => {
      state.failure = '等待回执超时，请在目标会话核对';
      child.kill();
    }, 600000);
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      try {
        acceptEvent(state, JSON.parse(line), report);
      } catch (error) {
        state.failure = error.message;
        child.kill();
      }
    });
    // exec can reject a resume before emitting any JSON. Keep only the tail for classification.
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      state.stderr = (state.stderr + chunk).slice(-4096);
    });
    child.stdin.on('error', (error) => {
      state.failure ||= error.message;
    });
    child.once('error', (error) => {
      state.failure ||= error.message;
    });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      const error = receiptError(state, code, signal);
      if (error) {
        reject(error);
      } else {
        resolve({ session: state.session, reply: state.reply });
      }
    });
    child.stdin.end(draft.body, 'utf8');
  });
}

module.exports = { dispatch };
