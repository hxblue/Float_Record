'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { RecordingStore, writableDirectory } = require('../desktop/file-store.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'float-files-test-'));
  t.after(async () => {
    if (
      path.dirname(root) !== os.tmpdir() ||
      !path.basename(root).startsWith('float-files-test-')
    ) {
      throw new Error('Unexpected cleanup path');
    }
    await fs.rm(root, { recursive: true, force: true });
  });
  const cache = path.join(root, 'cache'),
    downloads = path.join(root, 'downloads');
  await fs.mkdir(cache);
  await fs.mkdir(downloads);
  return { root, cache, downloads, store: new RecordingStore() };
}
const recording = (id = 'one') => ({
  id,
  name: 'HJ_20261022_220000.webm',
  bytes: new Uint8Array([1, 2, 3]),
});
test('directory validation rejects relative, missing and file paths without creating unwanted folders', async (t) => {
  const f = await fixture(t);
  await assert.rejects(writableDirectory('relative'), /绝对/);
  await assert.rejects(writableDirectory(path.join(f.root, 'missing')));
  const file = path.join(f.root, 'file');
  await fs.writeFile(file, 'x');
  await assert.rejects(writableDirectory(file), /不是文件夹/);
  assert.equal(await writableDirectory('  ' + f.cache + '  '), f.cache);
  assert.deepEqual(await fs.readdir(f.cache), []);
});
test('persistent cache, collision-safe batch download, and selected deletion preserve exported copies', async (t) => {
  const f = await fixture(t);
  await f.store.save(recording('one'), f.cache);
  await f.store.save(recording('two'), f.cache);
  const result = await f.store.download(['one', 'two'], f.downloads);
  assert.equal(
    result.every((item) => item.ok),
    true,
  );
  assert.notEqual(result[0].path, result[1].path);
  assert.deepEqual(await fs.readFile(result[0].path), Buffer.from([1, 2, 3]));
  const more = await f.store.download(['one'], f.downloads);
  assert.notEqual(more[0].path, result[0].path);
  await f.store.remove(['one']);
  assert.equal((await fs.readdir(f.cache)).length, 1);
  assert.equal((await fs.readdir(f.downloads)).length, 3);
  assert.equal(f.store.entries.has('two'), true);
  assert.equal((await f.store.download(['one'], f.downloads))[0].ok, false);
});
test('recording IDs and names cannot escape their cache directory; duplicate IDs cannot replace audio', async (t) => {
  const f = await fixture(t);
  for (const override of [
    { id: '../escape' },
    { name: '../escape.webm' },
    { name: 'HJ_2026.exe' },
    { bytes: 'text' },
  ]) {
    await assert.rejects(f.store.save({ ...recording(), ...override }, f.cache));
  }
  await f.store.save(recording(), f.cache);
  await assert.rejects(f.store.save(recording(), f.cache), /重复/);
  assert.equal((await fs.readdir(f.cache)).length, 1);
});
test('a failed cache can still export in-memory bytes without overwriting existing downloads', async (t) => {
  const f = await fixture(t);
  const first = await f.store.exportBytes([recording()], f.downloads),
    second = await f.store.exportBytes([recording()], f.downloads);
  assert.notEqual(first[0].path, second[0].path);
  assert.deepEqual(await fs.readFile(second[0].path), Buffer.from([1, 2, 3]));
});

test('same recording ID is reserved before awaiting even when directories differ', async (t) => {
  const f = await fixture(t);
  const first = f.store.save(recording('concurrent'), f.cache);
  await assert.rejects(f.store.save(recording('concurrent'), f.downloads), /重复/);
  await first;
  assert.equal((await fs.readdir(f.cache)).length, 1);
  assert.equal((await fs.readdir(f.downloads)).length, 0);
  assert.equal(f.store.entries.get('concurrent').path.startsWith(f.cache), true);
});

test('failed saves release the recording ID and preserve the primary write error when close also fails', async (t) => {
  const f = await fixture(t);
  const primary = new Error('synthetic write failure');
  let handle;
  const store = new RecordingStore({
    io: {
      ...fs,
      open: async (...args) => {
        handle = await fs.open(...args);
        return {
          writeFile: async () => {
            throw primary;
          },
          sync: () => handle.sync(),
          close: async () => {
            await handle.close();
            throw new Error('synthetic close failure');
          },
        };
      },
    },
  });
  const log = console.error;
  const diagnostics = [];
  console.error = (...args) => diagnostics.push(args);
  try {
    await assert.rejects(store.save(recording('retry'), f.cache), (error) => error === primary);
  } finally {
    console.error = log;
  }
  assert.equal(store.pendingIds.size, 0);
  assert.equal(store.entries.size, 0);
  assert.equal((await fs.readdir(f.cache)).length, 0);
  assert.equal(diagnostics[0][0], 'RECORDING_CLOSE_FAILED:');
  store.io = fs;
  await store.save(recording('retry'), f.cache);
  assert.equal(store.entries.has('retry'), true);
});
