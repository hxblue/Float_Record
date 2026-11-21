'use strict';

const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const { inspectAudio } = require('./audio-metadata.cjs');
const { writableDirectory } = require('./file-store.cjs');

async function outboxDirectory(value) {
  // This v1 contract is local-file only; do not silently turn it into SMB/HTTP.
  if (typeof value !== 'string' || /^(\\\\|\/\/)/.test(value.trim())) {
    throw new Error('交接目录必须是本机绝对路径，不支持网络共享');
  }
  return writableDirectory(value);
}

async function buildCompletion({
  entry,
  recordingId,
  bytes,
  requestedFormat,
  conversionError = null,
  io = fs,
}) {
  if (
    !entry?.completedAt ||
    !path.isAbsolute(entry.path) ||
    !/^[A-Za-z0-9-]{1,80}$/.test(recordingId)
  ) {
    throw new Error('缺少已关闭的录音保存结果');
  }
  const data =
    bytes instanceof ArrayBuffer
      ? Buffer.from(bytes)
      : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stat = await io.stat(entry.path);
  if (!stat.isFile() || stat.size !== data.length || entry.size !== stat.size) {
    throw new Error('保存后的录音大小校验失败');
  }
  const metadata = inspectAudio(data);
  const compatible = metadata.container === 'wav' && metadata.codec === 'pcm_s16le';
  const manifest = {
    protocolVersion: '1.0',
    eventType: 'recording.completed',
    recordingId,
    completedAt: entry.completedAt,
    audio: {
      path: entry.path,
      byteLength: stat.size,
      ...metadata,
      sha256: createHash('sha256').update(data).digest('hex'),
    },
    output: {
      requestedFormat,
      fallbackOccurred: requestedFormat === 'wav' && !compatible,
      conversionError,
    },
    consumer: {
      profile: 'pcm-wav-v1',
      supported: compatible,
      reason: compatible ? null : 'unsupported_actual_format',
    },
  };
  return manifest;
}

async function publishCompletion({
  entry,
  recordingId,
  bytes,
  requestedFormat,
  conversionError = null,
  directory,
  io = fs,
}) {
  const manifest = await buildCompletion({
    entry,
    recordingId,
    bytes,
    requestedFormat,
    conversionError,
    io,
  });
  const outbox = await outboxDirectory(directory);
  const destination = path.join(outbox, `${recordingId}.completed.json`);
  const temporary = path.join(outbox, `.${recordingId}.${randomUUID()}.tmp`);
  const lockPath = path.join(outbox, `.${recordingId}.publish.lock`);
  // Exclusive per-ID publication prevents cooperating producers from replacing
  // a historical manifest. A crash residue is ignored by consumers, not retried.
  const lock = await io.open(lockPath, 'wx');
  let temporaryCreated = false;
  try {
    try {
      const existing = JSON.parse(await io.readFile(destination, 'utf8'));
      if (JSON.stringify(existing) === JSON.stringify(manifest)) {
        return { status: 'published', manifestPath: destination, duplicate: true };
      }
      throw new Error('交接清单已存在且内容不同，拒绝覆盖');
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
    const handle = await io.open(temporary, 'wx');
    temporaryCreated = true;
    try {
      await handle.writeFile(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    // Same directory, closed JSON handle: readers only accept the final suffix.
    await io.rename(temporary, destination);
    temporaryCreated = false;
    return { status: 'published', manifestPath: destination, duplicate: false };
  } finally {
    if (temporaryCreated) {
      await io.unlink(temporary).catch((error) => {
        if (error.code !== 'ENOENT') {
          console.error('RESOURCE_CLEANUP_FAILED:', error.message);
        }
      });
    }
    await lock.close().catch((error) => console.error('HANDOFF_LOCK_CLOSE_FAILED:', error.message));
    await io.unlink(lockPath).catch((error) => {
      if (error.code !== 'ENOENT') {
        console.error('RESOURCE_CLEANUP_FAILED:', error.message);
      }
    });
  }
}

async function completeRecording({
  store,
  recording,
  storagePath,
  handoffEnabled = false,
  outboxPath = '',
  requestedFormat = 'webm',
  publish = publishCompletion,
}) {
  // save() resolves only after fsync and close. Failed conversion may still
  // supply a valid original container; failed saving must never publish.
  const saved = await store.save(recording, storagePath);
  if (!handoffEnabled) {
    return { ok: true, ...saved, handoff: { status: 'disabled' } };
  }
  try {
    const handoff = await publish({
      entry: store.entries.get(saved.id),
      recordingId: saved.id,
      bytes: recording.bytes,
      requestedFormat,
      conversionError:
        recording.conversionError === 'WAV_CONVERSION_FAILED' ? recording.conversionError : null,
      directory: outboxPath,
    });
    return { ok: true, ...saved, handoff };
  } catch (error) {
    return { ok: true, ...saved, handoff: { status: 'failed', error: error.message } };
  }
}

module.exports = { outboxDirectory, publishCompletion, completeRecording };
