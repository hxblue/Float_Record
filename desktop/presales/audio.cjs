'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');

const SAMPLE_RATE_HZ = 16000;

// Ported from voice-desk's import pipeline; deterministic WAV input bypasses
// FFmpeg, so automated verification never needs a device or a decoder install.
function pcmData(buffer) {
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('录音不是 PCM WAV。');
  }
  let valid = false;
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const name = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    if (offset + 8 + size > buffer.length) {
      throw new Error('录音文件不完整。');
    }
    if (name === 'fmt ' && size >= 16) {
      valid =
        buffer.readUInt16LE(offset + 8) === 1 &&
        buffer.readUInt16LE(offset + 10) === 1 &&
        buffer.readUInt32LE(offset + 12) === SAMPLE_RATE_HZ &&
        buffer.readUInt16LE(offset + 22) === 16;
    }
    if (name === 'data') {
      if (!valid || !size || size % 2) {
        throw new Error('录音需要转换为 16 kHz 单声道 PCM16。');
      }
      return buffer.subarray(offset + 8, offset + 8 + size);
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error('录音没有音频数据。');
}

function wavBytes(pcm) {
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE_HZ, 24);
  header.writeUInt32LE(SAMPLE_RATE_HZ * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function convert(source, output, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.env.FLOAT_RECORD_FFMPEG || process.env.VOICE_DESK_FFMPEG || 'ffmpeg',
      [
        '-nostdin',
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        source,
        '-t',
        '7201',
        '-vn',
        '-ar',
        '16000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        '-f',
        'wav',
        output,
      ],
      { windowsHide: true, signal, shell: false },
    );
    const timeout = setTimeout(() => child.kill(), 180000);
    child.stderr.resume();
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(
        new Error(
          error.code === 'ENOENT'
            ? '没有找到 FFmpeg，请配置音频转换程序后继续处理；原录音已保留。'
            : '音频转换中断，原录音已保留。',
          { cause: error },
        ),
      );
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error('录音无法解码或转换超时，原录音已保留。'));
      }
    });
  });
}

function boundary(pcm, start, samples) {
  if (samples - start <= SAMPLE_RATE_HZ * 140) {
    return samples;
  }
  let best = Infinity;
  let end = start + SAMPLE_RATE_HZ * 120;
  for (let at = start + SAMPLE_RATE_HZ * 110; at < start + SAMPLE_RATE_HZ * 130; at += 320) {
    let energy = 0;
    for (let n = at; n < at + 320; n++) {
      energy += pcm.readInt16LE(n * 2) ** 2;
    }
    if (energy < best) {
      best = energy;
      end = at;
    }
  }
  return end;
}

async function prepareRecording(directory, source, signal) {
  signal.throwIfAborted();
  const prepared = path.join(directory, 'prepared.wav');
  let pcm;
  try {
    pcm = pcmData(await fs.readFile(source));
  } catch {
    // Compressed containers and WAVs at another rate share the same conversion path.
    await convert(source, prepared, signal);
    pcm = pcmData(await fs.readFile(prepared));
  }
  const samples = pcm.length / 2;
  if (samples / SAMPLE_RATE_HZ > 7200) {
    throw new Error('本版支持两小时以内的录音，原录音已保留，请拆分后重试。');
  }
  const chunks = [];
  for (let start = 0; start < samples;) {
    signal.throwIfAborted();
    const end = boundary(pcm, start, samples);
    const filename = path.join(directory, `chunk-${chunks.length + 1}.wav`);
    await fs.writeFile(filename, wavBytes(pcm.subarray(start * 2, end * 2)));
    chunks.push({ filename, start: start / SAMPLE_RATE_HZ, end: end / SAMPLE_RATE_HZ });
    start = end;
  }
  return chunks;
}

module.exports = { prepareRecording, pcmData, wavBytes };
