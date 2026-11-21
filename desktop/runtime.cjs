'use strict';

const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const manifestName = '.float-record-runtime.json';

function hashFile(file) {
  const hash = crypto.createHash('sha256');
  const descriptor = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let length;
    while ((length = fs.readSync(descriptor, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, length));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(descriptor);
  }
}

function listFiles(directory, relative = '') {
  return fs
    .readdirSync(path.join(directory, relative), { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => {
      const name = path.join(relative, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(`Unexpected runtime symlink: ${name}`);
      }
      return entry.isDirectory() ? listFiles(directory, name) : [name];
    });
}

// Re-create bytes in the user application directory. File-copy APIs may carry
// the workspace's Low Mandatory Label along with an executable's metadata.
function copyBytes(source, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const input = fs.openSync(source, 'r');
  const output = fs.openSync(destination, 'wx');
  const hash = crypto.createHash('sha256');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let length;
    while ((length = fs.readSync(input, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, length));
      let offset = 0;
      while (offset < length) {
        offset += fs.writeSync(output, buffer, offset, length - offset);
      }
    }
    return { size: fs.fstatSync(output).size, sha256: hash.digest('hex') };
  } finally {
    fs.closeSync(input);
    fs.closeSync(output);
  }
}

function cacheValid(directory, manifest) {
  try {
    return Object.entries(manifest.files).every(([name, expected]) => {
      const file = path.join(directory, name);
      return (
        fs.lstatSync(file).isFile() &&
        fs.statSync(file).size === expected.size &&
        hashFile(file) === expected.sha256
      );
    });
  } catch {
    return false;
  }
}

function prepareRuntime({
  sourceExecutable,
  version,
  platform = process.platform,
  arch = process.arch,
  localAppData = process.env.LOCALAPPDATA,
}) {
  if (platform !== 'win32') {
    return { executable: sourceExecutable, staged: false, reused: true };
  }
  if (!localAppData) {
    throw new Error('LOCALAPPDATA is unavailable; cannot prepare the desktop runtime.');
  }
  if (!/^[0-9A-Za-z.-]+$/.test(version) || !/^[0-9A-Za-z_-]+$/.test(arch)) {
    throw new Error('Invalid runtime version or architecture.');
  }
  const sourceDirectory = path.dirname(sourceExecutable);
  const fingerprint = hashFile(sourceExecutable);
  const parent = path.join(localAppData, 'FloatRecord', 'runtime');
  const cachePrefix = `electron-${version}-win32-${arch}-${fingerprint.slice(0, 12)}`;
  fs.mkdirSync(parent, { recursive: true });
  const cache = fs
    .readdirSync(parent, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(cachePrefix + '-'))
    .map((entry) => path.join(parent, entry.name));
  for (const directory of cache) {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(directory, manifestName), 'utf8'));
      if (
        manifest.sourceSha256 === fingerprint &&
        manifest.version === version &&
        manifest.files['electron.exe']?.sha256 === fingerprint &&
        cacheValid(directory, manifest)
      ) {
        return { executable: path.join(directory, 'electron.exe'), staged: true, reused: true };
      }
    } catch {
      /* Incomplete or damaged caches are left untouched; create a new one. */
    }
  }
  const directory = path.join(parent, cachePrefix + '-' + crypto.randomUUID());
  fs.mkdirSync(directory);
  const files = {};
  for (const name of listFiles(sourceDirectory)) {
    files[name] = copyBytes(path.join(sourceDirectory, name), path.join(directory, name));
  }
  const manifest = { version, sourceSha256: fingerprint, files };
  if (!cacheValid(directory, manifest)) {
    throw new Error('Desktop runtime failed SHA-256 verification.');
  }
  fs.writeFileSync(path.join(directory, manifestName), JSON.stringify(manifest), { flag: 'wx' });
  return { executable: path.join(directory, 'electron.exe'), staged: true, reused: false };
}

function runtimeEnvironment(environment = process.env) {
  const result = { ...environment };
  delete result.ELECTRON_RUN_AS_NODE;
  return result;
}

function verifyRuntime(executable, { run = spawnSync, env = runtimeEnvironment() } = {}) {
  const result = run(executable, ['--version'], {
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10000,
  });
  if (!result.error && result.status === 0) {
    return { ok: true, version: result.stdout.trim() };
  }
  const status =
    result.status === null || result.status === undefined
      ? null
      : `0x${(result.status >>> 0).toString(16).toUpperCase()}`;
  return {
    ok: false,
    status,
    message:
      result.error?.message || result.stderr?.trim() || 'Electron exited before app startup.',
  };
}

module.exports = { prepareRuntime, verifyRuntime, runtimeEnvironment };
