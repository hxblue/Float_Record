'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { prepareRuntime, runtimeEnvironment, verifyRuntime } = require('./runtime.cjs');

const background = process.argv.includes('--background');
let log = null;
if (background) {
  const directory = path.join(
    process.env.LOCALAPPDATA || require('node:os').tmpdir(),
    'FloatRecord',
    'logs',
  );
  fs.mkdirSync(directory, { recursive: true });
  log = fs.openSync(path.join(directory, 'desktop.log'), 'a');
  fs.writeSync(log, `\n[${new Date().toISOString()}] Desktop launch\n`);
}
let runtime;
try {
  runtime = prepareRuntime({
    sourceExecutable: require('electron'),
    version: require('electron/package.json').version,
  });
} catch (error) {
  console.error('Cannot prepare the desktop runtime:', error.message);
  process.exit(1);
}
const environment = runtimeEnvironment();
const diagnostic = process.argv.includes('--diagnose');
if (diagnostic || process.argv.includes('--smoke-test')) {
  const verification = verifyRuntime(runtime.executable, { env: environment });
  if (diagnostic) {
    console.log(JSON.stringify({ ...verification, ...runtime }, null, 2));
  }
  if (!verification.ok) {
    console.error(
      `Electron runtime check failed (${verification.status || 'launch error'}): ${verification.message}`,
    );
    console.error(
      'The executable cache must be in a normal Windows application directory, outside Low Integrity workspace storage.',
    );
    process.exit(1);
  }
  if (diagnostic) {
    process.exit(0);
  }
}

// Chromium caches and saved floating positions belong to the interactive profile.
// Keep native smokes independent of a running recorder, including under fractional DPI.
const isolatedProfile =
  process.argv.includes('--smoke-test') &&
  !process.argv.some((arg) => arg.startsWith('--user-data-dir='))
    ? fs.mkdtempSync(path.join(os.tmpdir(), 'float-record-ui-'))
    : null;
const child = spawn(
  runtime.executable,
  [
    path.join(__dirname, 'main.cjs'),
    ...process.argv.slice(2).filter((argument) => argument !== '--background'),
    ...(isolatedProfile ? ['--user-data-dir=' + isolatedProfile] : []),
  ],
  {
    env: environment,
    stdio: background ? ['ignore', log, log] : 'inherit',
    windowsHide: true,
  },
);
child.once('error', (error) => {
  console.error('Cannot launch Electron:', error.message);
  if (log !== null) {
    fs.writeSync(log, `Launch error: ${error.message}\n`);
    fs.closeSync(log);
    log = null;
  }
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  if (
    isolatedProfile &&
    path.dirname(isolatedProfile) === os.tmpdir() &&
    path.basename(isolatedProfile).startsWith('float-record-ui-')
  ) {
    try {
      fs.rmSync(isolatedProfile, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      console.warn('Cannot clean up test profile:', error.message);
    }
  }
  if (code !== 0) {
    const status =
      typeof code === 'number' ? `0x${(code >>> 0).toString(16).toUpperCase()}` : signal;
    console.error(`Electron exited before completing the run (${status}).`);
  }
  if (log !== null) {
    fs.writeSync(log, `Exit: ${code ?? signal}\n`);
    fs.closeSync(log);
    log = null;
  }
  process.exitCode = code === 0 ? 0 : 1;
});
