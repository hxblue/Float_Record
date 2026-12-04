'use strict';

const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

const INITIALIZE = {
  clientInfo: { name: 'float_record', version: '1.1' },
  capabilities: { experimentalApi: true },
};

function codexExecutable() {
  return process.env.HJ_CODEX_EXE || process.env.CODEX_APP_RUNTIME_CLI_PATH || 'codex.exe';
}

function codexEnvironment() {
  const env = { ...process.env };
  delete env.FLOAT_RECORD_ORGANIZER_API_KEY;
  return env;
}

// The owner of the callback owns this stdio session; every RPC has a deadline.
async function withCodexServer(run) {
  const child = spawn(codexExecutable(), ['app-server'], {
    env: codexEnvironment(),
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const lines = createInterface({ input: child.stdout });
  let serial = 0,
    stopped;
  const pending = new Map();
  function stop(error) {
    stopped ||= error;
    for (const call of pending.values()) {
      call.reject(stopped);
    }
    pending.clear();
  }
  child.on('error', stop);
  child.stdin.on('error', stop);
  child.on('close', (code) => stop(new Error('Codex 会话服务已退出（' + code + '）')));
  lines.on('line', (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch (error) {
      stop(error);
      return;
    }
    const call = pending.get(msg.id);
    if (!call) {
      return;
    }
    if (msg.error) {
      call.reject(
        Object.assign(new Error(msg.error.message || 'Codex 拒绝请求'), {
          code: 'CODEX_RPC_REJECTED',
        }),
      );
    } else {
      call.resolve(msg.result);
    }
  });
  async function rpc(method, params) {
    if (stopped) {
      throw stopped;
    }
    const id = ++serial;
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Codex 请求超时：' + method)), 15000);
        pending.set(id, { resolve, reject });
        child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
      });
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  }
  try {
    await rpc('initialize', INITIALIZE);
    child.stdin.write('{"method":"initialized"}\n');
    return await run(rpc);
  } finally {
    lines.close();
    child.stdin.end();
    child.kill();
  }
}
module.exports = { codexEnvironment, codexExecutable, withCodexServer };
