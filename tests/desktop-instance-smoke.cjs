'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { prepareRuntime, runtimeEnvironment } = require('../desktop/runtime.cjs');

function launchInstance(runtime, profile, children) {
  const child = spawn(runtime.executable, [path.join(__dirname, 'fixtures', 'instance-host.cjs')], {
    env: runtimeEnvironment({ ...process.env, FLOAT_RECORD_TEST_PROFILE: profile }),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const result = { child, output: '', errors: '', exited: false };
  children.push(result);
  child.stdout.on('data', (bytes) => {
    result.output += bytes;
  });
  child.stderr.on('data', (bytes) => {
    result.errors += bytes;
  });
  result.done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => {
      result.exited = true;
      resolve(code);
    });
  });
  return result;
}

async function main() {
  const runtime = prepareRuntime({
    sourceExecutable: require('electron'),
    version: require('electron/package.json').version,
  });
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'float-instance-test-'));
  const profile = path.join(root, 'profile');
  await fs.mkdir(profile);
  const children = [];

  try {
    const first = launchInstance(runtime, profile, children),
      until = Date.now() + 10000;
    while (!first.output.includes('INSTANCE_READY')) {
      if (first.exited || Date.now() > until) {
        throw new Error('First instance not ready: ' + first.output + first.errors);
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    }
    const second = launchInstance(runtime, profile, children);
    const codes = await Promise.all([first.done, second.done]);
    assert.deepEqual(codes, [0, 0], children.map((item) => item.output + item.errors).join('\n'));
    assert.ok(first.output.includes('INSTANCE_SECOND_RECEIVED'));
    assert.equal(
      (
        children
          .map((item) => item.output)
          .join('')
          .match(/INSTANCE_WINDOW_CREATED/g) || []
      ).length,
      1,
    );
    console.log(
      'DESKTOP_INSTANCE_SMOKE_OK: real main; same isolated profile; one hidden window; second launch wakes existing instance; both exit 0; no capture.',
    );
  } finally {
    for (const item of children) {
      if (!item.exited) {
        item.child.kill();
      }
    }
    await Promise.allSettled(children.map((item) => item.done));
    assert.equal(path.dirname(root), os.tmpdir());
    assert.ok(path.basename(root).startsWith('float-instance-test-'));
    await fs.rm(root, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
