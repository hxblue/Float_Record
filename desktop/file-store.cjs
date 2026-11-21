'use strict';
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const constants = require('node:fs').constants;

async function writableDirectory(value) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.includes('\0') ||
    !path.isAbsolute(value.trim())
  ) {
    throw new Error('请输入绝对文件夹路径');
  }
  const directory = path.resolve(value.trim());
  const stat = await fs.stat(directory);
  if (!stat.isDirectory()) {
    throw new Error('目标不是文件夹');
  }
  const probe = path.join(directory, '.float-record-write-' + randomUUID());
  await fs.writeFile(probe, '', { flag: 'wx' });
  await fs.unlink(probe);
  return directory;
}
function safeName(value) {
  if (
    typeof value !== 'string' ||
    value !== path.basename(value) ||
    !/^HJ_[0-9_]+\.(webm|wav|ogg|m4a)$/.test(value)
  ) {
    throw new Error('无效的录音文件名');
  }
  return value;
}
async function copyWithoutOverwrite(entry, targetDirectory) {
  const extension = path.extname(entry.name),
    stem = path.basename(entry.name, extension);
  let target;
  for (let suffix = 0; suffix < 10000; suffix++) {
    target = path.join(targetDirectory, stem + (suffix ? '_' + suffix : '') + extension);
    try {
      await fs.copyFile(entry.path, target, constants.COPYFILE_EXCL);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') {
        throw error;
      }
      if (suffix === 9999) {
        throw new Error('同名文件过多', { cause: error });
      }
    }
  }

  return target;
}

class RecordingStore {
  constructor({ io = fs } = {}) {
    this.entries = new Map();
    this.pendingIds = new Set();
    this.io = io;
  }

  async save({ id, name, bytes }, directory) {
    if (
      typeof id !== 'string' ||
      !/^[A-Za-z0-9-]{1,80}$/.test(id) ||
      this.entries.has(id) ||
      this.pendingIds.has(id)
    ) {
      throw new Error('无效或重复的录音 ID');
    }
    // Reserve before the first await, including writes to different directories.
    this.pendingIds.add(id);
    try {
      return await this.#writeRecording({ id, name, bytes }, directory);
    } finally {
      this.pendingIds.delete(id);
    }
  }

  async #writeRecording({ id, name, bytes }, directory) {
    safeName(name);
    if (!(bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(bytes)) {
      throw new Error('无效的录音数据');
    }
    const data =
      bytes instanceof ArrayBuffer
        ? Buffer.from(bytes)
        : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (!data.length) {
      throw new Error('录音内容为空');
    }
    const targetDirectory = await writableDirectory(directory);
    const target = path.join(targetDirectory, id + '_' + name);
    // wx forbids replacing an existing file or following a planted symlink.
    const handle = await this.io.open(target, 'wx');
    try {
      await handle.writeFile(data);
      await handle.sync();
    } catch (error) {
      await handle.close().catch((closeError) => {
        console.error('RECORDING_CLOSE_FAILED:', closeError.message);
      });
      await this.io.unlink(target).catch((error) => {
        if (error.code !== 'ENOENT') {
          console.error('RESOURCE_CLEANUP_FAILED:', error.message);
        }
      });
      throw error;
    }
    await handle.close();
    this.entries.set(id, {
      path: target,
      name,
      size: data.length,
      completedAt: new Date().toISOString(),
    });
    return { id, size: data.length };
  }

  async download(ids, directory) {
    const targetDirectory = await writableDirectory(directory);
    const results = [];
    for (const id of ids) {
      const entry = this.entries.get(id);
      if (!entry) {
        results.push({ id, ok: false, error: '缓存不存在，无法下载' });
        continue;
      }
      try {
        const target = await copyWithoutOverwrite(entry, targetDirectory);
        results.push({ id, ok: true, path: target });
      } catch (error) {
        results.push({ id, ok: false, error: error.message });
      }
    }
    return results;
  }

  async exportBytes(items, directory) {
    const targetDirectory = await writableDirectory(directory),
      results = [];
    for (const item of items) {
      safeName(item.name);
      const data =
        item.bytes instanceof ArrayBuffer
          ? Buffer.from(item.bytes)
          : ArrayBuffer.isView(item.bytes)
            ? Buffer.from(item.bytes.buffer, item.bytes.byteOffset, item.bytes.byteLength)
            : null;
      if (!data || !data.length) {
        throw new Error('无效的导出数据');
      }
      const extension = path.extname(item.name),
        stem = path.basename(item.name, extension);
      for (let suffix = 0; suffix < 10000; suffix++) {
        const target = path.join(targetDirectory, stem + (suffix ? '_' + suffix : '') + extension);
        let handle;
        try {
          handle = await fs.open(target, 'wx');
          try {
            await handle.writeFile(data);
            await handle.sync();
          } catch (error) {
            await handle.close();
            handle = null;
            await fs.unlink(target).catch((error) => {
              if (error.code !== 'ENOENT') {
                console.error('RESOURCE_CLEANUP_FAILED:', error.message);
              }
            });
            throw error;
          }
          await handle.close();
          results.push({ id: item.id, ok: true, path: target });
          break;
        } catch (error) {
          if (error.code !== 'EEXIST' || suffix === 9999) {
            throw error;
          }
        }
      }
    }
    return results;
  }

  async remove(ids) {
    const results = [];
    for (const id of ids) {
      const entry = this.entries.get(id);
      try {
        if (entry) {
          await fs.unlink(entry.path).catch((error) => {
            if (error.code !== 'ENOENT') {
              throw error;
            }
          });
        }
        this.entries.delete(id);
        results.push({ id, ok: true });
      } catch (error) {
        results.push({ id, ok: false, error: error.message });
      }
    }
    return results;
  }
}
module.exports = { RecordingStore, writableDirectory };
