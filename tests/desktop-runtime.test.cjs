'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { prepareRuntime, runtimeEnvironment, verifyRuntime } = require('../desktop/runtime.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'float-record-runtime-test-'));
  t.after(() => {
    assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const source = path.join(directory, 'workspace', 'dist');
  fs.mkdirSync(path.join(source, 'locales'), { recursive: true });
  fs.writeFileSync(path.join(source, 'electron.exe'), 'executable bytes');
  fs.writeFileSync(path.join(source, 'resources.pak'), 'resource bytes');
  fs.writeFileSync(path.join(source, 'locales', 'zh-CN.pak'), 'locale bytes');
  return {
    source,
    options: {
      sourceExecutable: path.join(source, 'electron.exe'),
      version: '45.0.0',
      arch: 'x64',
      platform: 'win32',
      localAppData: path.join(directory, 'local'),
    },
  };
}

test('runtime staging creates all executable and resource bytes outside the workspace', (t) => {
  const { source, options } = fixture(t);
  const result = prepareRuntime(options);
  assert.equal(result.staged, true);
  assert.equal(result.reused, false);
  assert.ok(result.executable.startsWith(options.localAppData + path.sep));
  const staged = path.dirname(result.executable);
  for (const name of ['electron.exe', 'resources.pak', path.join('locales', 'zh-CN.pak')]) {
    assert.deepEqual(
      fs.readFileSync(path.join(staged, name)),
      fs.readFileSync(path.join(source, name)),
    );
  }
  assert.equal(prepareRuntime(options).executable, result.executable);
  assert.equal(prepareRuntime(options).reused, true);
});

test('same-size cache corruption is detected by SHA-256 and repaired into a new directory', (t) => {
  const { options } = fixture(t);
  const original = prepareRuntime(options);
  const resource = path.join(path.dirname(original.executable), 'resources.pak');
  const size = fs.statSync(resource).size;
  fs.writeFileSync(resource, Buffer.alloc(size, 0x78));
  const repaired = prepareRuntime(options);
  assert.notEqual(repaired.executable, original.executable);
  assert.equal(repaired.reused, false);
  assert.equal(
    fs.readFileSync(path.join(path.dirname(repaired.executable), 'resources.pak'), 'utf8'),
    'resource bytes',
  );
  assert.equal(fs.readFileSync(resource, 'utf8'), 'x'.repeat(size));
});

test('a changed source binary gets a separate runtime without deleting previous installations', (t) => {
  const { options } = fixture(t);
  const original = prepareRuntime(options);
  fs.writeFileSync(options.sourceExecutable, 'updated executable bytes');
  const updated = prepareRuntime(options);
  assert.notEqual(original.executable, updated.executable);
  assert.equal(fs.readFileSync(original.executable, 'utf8'), 'executable bytes');
  assert.equal(fs.readFileSync(updated.executable, 'utf8'), 'updated executable bytes');
});

test('non-Windows execution uses its installed runtime without staging', () => {
  assert.deepEqual(prepareRuntime({ sourceExecutable: '/app/electron', platform: 'linux' }), {
    executable: '/app/electron',
    staged: false,
    reused: true,
  });
});

test('runtime diagnostics preserve sandboxing and surface the actual native exit status', () => {
  const env = runtimeEnvironment({ ELECTRON_RUN_AS_NODE: '1', EXAMPLE: 'kept' });
  assert.deepEqual(env, { EXAMPLE: 'kept' });
  const success = verifyRuntime('electron.exe', {
    env,
    run: (_file, args, options) => {
      assert.deepEqual(args, ['--version']);
      assert.equal(options.windowsHide, true);
      assert.deepEqual(options.env, env);
      return { status: 0, stdout: '\r\nv45.0.0\n' };
    },
  });
  assert.deepEqual(success, { ok: true, version: 'v45.0.0' });
  assert.deepEqual(
    verifyRuntime('electron.exe', { run: () => ({ status: 2147483651, stderr: '' }) }),
    {
      ok: false,
      status: '0x80000003',
      message: 'Electron exited before app startup.',
    },
  );
  const main = fs.readFileSync(path.join(__dirname, '../desktop/main.cjs'), 'utf8');
  const launcher = fs.readFileSync(path.join(__dirname, '../desktop/launch.cjs'), 'utf8');
  const windows = fs.readFileSync(path.join(__dirname, '../desktop/window-transport.cjs'), 'utf8');
  assert.match(windows, /sandbox:\s*true/);
  assert.doesNotMatch(main + windows + launcher, /--no-sandbox|disableHardwareAcceleration/);
});
