'use strict';

const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const { KINDS, UUID } = require('./store.cjs');

const EXTENSIONS = ['.wav', '.webm', '.m4a', '.mp3', '.flac', '.ogg', '.aac', '.wma'];

function recordingFolder(directory, projectId, recordingId) {
  if (!UUID.test(projectId) || !UUID.test(recordingId)) {
    throw new Error('项目或录音编号无效。');
  }
  return path.join(directory, 'recordings', projectId, recordingId);
}

function originalPath(directory, projectId, recording) {
  const extension = path.extname(recording.originalName).toLowerCase();
  if (!EXTENSIONS.includes(extension)) {
    throw new Error('不支持的录音格式。');
  }
  return path.join(recordingFolder(directory, projectId, recording.id), 'original' + extension);
}

async function archiveRecording({ store, projectId, sourcePath, kind, id = randomUUID(), signal }) {
  const project = store.get(projectId);
  if (project.recordings.some((recording) => recording.id === id)) {
    return id;
  }
  const stat = await fsp.stat(sourcePath);
  if (!stat.isFile() || stat.size <= 0 || stat.size > 1024 ** 3 || !KINDS.includes(kind)) {
    throw new Error('请选择 1 GB 以内的非空录音，并核对资料类型。');
  }
  const recording = {
    id,
    originalName: path.basename(sourcePath),
    size: stat.size,
    kind,
    at: new Date().toISOString(),
  };
  const destination = originalPath(store.directory, projectId, recording);
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  const temporary = destination + '.' + randomUUID() + '.tmp';
  let linked = false;
  try {
    const hash = createHash('sha256');
    await pipeline(
      fs.createReadStream(sourcePath),
      new Transform({
        transform(chunk, _encoding, callback) {
          hash.update(chunk);
          callback(null, chunk);
        },
      }),
      fs.createWriteStream(temporary, { flags: 'wx' }),
      { signal },
    );
    // Keep an owned copy: deleting Float Record's session cache must not break a retry.
    await fsp.link(temporary, destination);
    linked = true;
    store.addRecording(projectId, { ...recording, sha256: hash.digest('hex') });
    return id;
  } catch (error) {
    if (linked) {
      await fsp.unlink(destination).catch((cleanupError) => {
        console.error('PROJECT_ARCHIVE_CLEANUP_FAILED:', cleanupError.message);
      });
    }
    throw error;
  } finally {
    await fsp.unlink(temporary).catch((error) => {
      if (error.code !== 'ENOENT') {
        console.error('PROJECT_ARCHIVE_CLEANUP_FAILED:', error.message);
      }
    });
  }
}

module.exports = { archiveRecording, originalPath, recordingFolder, EXTENSIONS };
