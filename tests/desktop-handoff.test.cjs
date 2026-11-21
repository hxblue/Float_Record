'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { encodeWave } = require('../audio-codec.js');
const { inspectAudio } = require('../desktop/audio-metadata.cjs');
const { RecordingStore } = require('../desktop/file-store.cjs');
const { completeRecording, outboxDirectory, publishCompletion } = require('../desktop/handoff.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'float-handoff-test-'));
  t.after(async () => {
    assert.equal(path.dirname(root), os.tmpdir());
    assert.ok(path.basename(root).startsWith('float-handoff-test-'));
    await fs.rm(root, { recursive: true, force: true });
  });
  const storagePath = path.join(root, 'audio'),
    outboxPath = path.join(root, 'outbox');
  await fs.mkdir(storagePath);
  await fs.mkdir(outboxPath);
  const bytes = encodeWave({
    numberOfChannels: 1,
    sampleRate: 16000,
    length: 160,
    getChannelData: () => new Float32Array(160),
  });
  const recording = { id: randomUUID(), name: 'HJ_20261023_123456.wav', bytes };
  return {
    root,
    storagePath,
    outboxPath,
    recording,
    store: new RecordingStore(),
    handoffEnabled: true,
    requestedFormat: 'wav',
  };
}
async function manifestFor(f, id = f.recording.id) {
  return JSON.parse(await fs.readFile(path.join(f.outboxPath, `${id}.completed.json`), 'utf8'));
}
const webm = () =>
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]);

function orderedPublisher(f, order) {
  return (value) =>
    publishCompletion({
      ...value,
      io: {
        ...fs,
        open: async (...args) => {
          const handle = await fs.open(...args);
          if (!String(args[0]).endsWith('.tmp')) {
            return handle;
          }
          return {
            writeFile: (...args) => handle.writeFile(...args),
            sync: async () => {
              await handle.sync();
              order.push('json-sync');
            },
            close: async () => {
              await handle.close();
              order.push('json-close');
            },
          };
        },
        rename: async (from, to) => {
          assert.deepEqual(order, ['audio-sync', 'audio-close', 'json-sync', 'json-close']);
          assert.equal(path.dirname(from), path.dirname(to));
          assert.ok(from.endsWith('.tmp'));
          assert.ok(to.endsWith('.completed.json'));
          assert.equal(
            (await fs.readdir(f.outboxPath)).some((name) => name.endsWith('.completed.json')),
            false,
          );
          assert.equal((await fs.readFile(from, 'utf8')).includes(f.recording.id), true);
          order.push('rename');
          await fs.rename(from, to);
        },
      },
    });
}

test('a normal PCM WAV publishes only after audio sync/close and a closed JSON is atomically renamed', async (t) => {
  const f = await fixture(t),
    order = [];
  f.store = new RecordingStore({
    io: {
      ...fs,
      open: async (...args) => {
        const handle = await fs.open(...args);
        return {
          writeFile: (...args) => handle.writeFile(...args),
          sync: async () => {
            await handle.sync();
            order.push('audio-sync');
          },
          close: async () => {
            await handle.close();
            order.push('audio-close');
          },
        };
      },
    },
  });
  const publish = orderedPublisher(f, order);
  const result = await completeRecording({ ...f, publish });
  assert.equal(result.ok, true);
  assert.equal(result.handoff.status, 'published');
  const manifest = await manifestFor(f);
  assert.equal(manifest.protocolVersion, '1.0');
  assert.equal(manifest.eventType, 'recording.completed');
  assert.equal(manifest.recordingId, f.recording.id);
  assert.match(manifest.completedAt, /^\d{4}-.*Z$/);
  assert.equal(path.isAbsolute(manifest.audio.path), true);
  assert.equal(manifest.audio.byteLength, 364);
  assert.deepEqual(
    { ...manifest.audio, path: '', sha256: '' },
    {
      path: '',
      sha256: '',
      byteLength: 364,
      container: 'wav',
      codec: 'pcm_s16le',
      durationMs: 10,
      sampleRateHz: 16000,
      channels: 1,
      bitsPerSample: 16,
    },
  );
  assert.equal(manifest.consumer.supported, true);
  assert.equal(manifest.output.fallbackOccurred, false);
  assert.deepEqual(await fs.readdir(f.outboxPath), [`${f.recording.id}.completed.json`]);
});

test('outbox survives a fresh consumer process, supports recordingId deduplication and never overwrites historical audio', async (t) => {
  const f = await fixture(t);
  await completeRecording(f);
  const first = await manifestFor(f);
  await fs.writeFile(path.join(f.outboxPath, '.crash-residue.tmp'), 'unfinished JSON');
  const script = `const fs=require('node:fs'),path=require('node:path');const dir=process.argv[1],ledger=process.argv[2];const seen=new Set(fs.existsSync(ledger)?JSON.parse(fs.readFileSync(ledger,'utf8')):[]);let accepted=0;for(let pass=0;pass<2;pass++)for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.completed.json'))){const value=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));if(seen.has(value.recordingId))continue;seen.add(value.recordingId);if(fs.statSync(value.audio.path).size!==value.audio.byteLength)process.exit(2);accepted++;}fs.writeFileSync(ledger,JSON.stringify([...seen]));console.log(JSON.stringify({accepted,ids:[...seen]}));`;
  const readInNewProcess = () =>
    JSON.parse(
      execFileSync(
        process.execPath,
        ['-e', script, f.outboxPath, path.join(f.root, 'consumer-ledger.json')],
        { encoding: 'utf8', windowsHide: true },
      ),
    );
  const consumed = readInNewProcess();
  assert.deepEqual(consumed, { accepted: 1, ids: [f.recording.id] });
  assert.deepEqual(readInNewProcess(), { accepted: 0, ids: [f.recording.id] });
  const secondStore = new RecordingStore();
  await assert.rejects(completeRecording({ ...f, store: secondStore }), /EEXIST/);
  const id = randomUUID();
  await completeRecording({ ...f, store: secondStore, recording: { ...f.recording, id } });
  assert.equal(
    (await fs.readdir(f.outboxPath)).filter((name) => name.endsWith('.completed.json')).length,
    2,
  );
  assert.equal((await fs.readFile(first.audio.path)).length, first.audio.byteLength);
  assert.deepEqual(await manifestFor(f), first);
});

test('a conversion fallback publishes the actual compressed container, never wav based on extension', async (t) => {
  const f = await fixture(t);
  // Deliberately misleading extension; format metadata must still come from bytes.
  f.recording.bytes = webm();
  f.recording.conversionError = 'WAV_CONVERSION_FAILED';
  await completeRecording(f);
  const value = await manifestFor(f);
  assert.equal(value.audio.container, 'webm');
  assert.equal(value.audio.codec, null);
  assert.equal(value.audio.durationMs, null);
  assert.equal(value.audio.sampleRateHz, null);
  assert.equal(value.audio.channels, null);
  assert.equal(value.output.requestedFormat, 'wav');
  assert.equal(value.output.fallbackOccurred, true);
  assert.equal(value.output.conversionError, 'WAV_CONVERSION_FAILED');
  assert.deepEqual(value.consumer, {
    profile: 'pcm-wav-v1',
    supported: false,
    reason: 'unsupported_actual_format',
  });
});

test('disabled handoff ignores a broken outbox and still saves audio without creating any notification', async (t) => {
  const f = await fixture(t);
  const result = await completeRecording({
    ...f,
    handoffEnabled: false,
    outboxPath: 'not/a/directory',
  });
  assert.equal(result.handoff.status, 'disabled');
  assert.equal(result.ok, true);
  assert.equal((await fs.readdir(f.storagePath)).length, 1);
  assert.deepEqual(await fs.readdir(f.outboxPath), []);
});

test('saving, sync or close failure never publishes a completion', async (t) => {
  for (const method of ['writeFile', 'sync', 'close']) {
    const f = await fixture(t);
    f.store = new RecordingStore({
      io: {
        ...fs,
        open: async (...args) => {
          const handle = await fs.open(...args);
          return {
            writeFile: async (...args) => {
              if (method === 'writeFile') {
                throw new Error('write failed');
              }
              return handle.writeFile(...args);
            },
            sync: async () => {
              if (method === 'sync') {
                throw new Error('sync failed');
              }
              return handle.sync();
            },
            close: async () => {
              await handle.close();
              if (method === 'close') {
                throw new Error('close failed');
              }
            },
          };
        },
      },
    });
    let published = false;
    await assert.rejects(
      completeRecording({
        ...f,
        publish: async () => {
          published = true;
        },
      }),
      /failed/,
    );
    assert.equal(published, false);
    assert.deepEqual(await fs.readdir(f.outboxPath), []);
  }
  const f = await fixture(t);
  await assert.rejects(completeRecording({ ...f, storagePath: path.join(f.root, 'absent') }));
  assert.deepEqual(await fs.readdir(f.outboxPath), []);
});

test('invalid or vanished outbox reports notification failure without deleting successful audio', async (t) => {
  const f = await fixture(t);
  for (const directory of ['relative', path.join(f.root, 'missing')]) {
    const result = await completeRecording({
      ...f,
      recording: { ...f.recording, id: randomUUID() },
      outboxPath: directory,
    });
    assert.equal(result.ok, true);
    assert.equal(result.handoff.status, 'failed');
    assert.ok(result.handoff.error);
  }
  await assert.rejects(outboxDirectory('\\\\server\\share'), /本机/);
  const file = path.join(f.root, 'not-folder');
  await fs.writeFile(file, 'x');
  await assert.rejects(outboxDirectory(file), /不是文件夹/);
  assert.equal((await fs.readdir(f.storagePath)).length, 2);
  assert.deepEqual(await fs.readdir(f.outboxPath), []);
});

test('JSON write/sync/close/rename failures expose no final manifest and preserve saved audio', async (t) => {
  for (const failure of ['write', 'sync', 'close', 'rename']) {
    const f = await fixture(t);
    const publish = (value) =>
      publishCompletion({
        ...value,
        io: {
          ...fs,
          rename: async (...args) => {
            if (failure === 'rename') {
              throw new Error('rename failed');
            }
            return fs.rename(...args);
          },
          open: async (...args) => {
            const handle = await fs.open(...args);
            if (!String(args[0]).endsWith('.tmp')) {
              return handle;
            }
            return {
              writeFile: async (...args) => {
                if (failure === 'write') {
                  throw new Error('json write failed');
                }
                return handle.writeFile(...args);
              },
              sync: async () => {
                if (failure === 'sync') {
                  throw new Error('json sync failed');
                }
                return handle.sync();
              },
              close: async () => {
                await handle.close();
                if (failure === 'close') {
                  throw new Error('json close failed');
                }
              },
            };
          },
        },
      });
    const result = await completeRecording({ ...f, publish });
    assert.equal(result.ok, true);
    assert.equal(result.handoff.status, 'failed');
    assert.deepEqual(await fs.readdir(f.outboxPath), []);
    assert.equal((await fs.readdir(f.storagePath)).length, 1);
  }
});

test('repeat publication is idempotent and conflicting history is never replaced', async (t) => {
  const f = await fixture(t);
  await completeRecording(f);
  const value = {
    entry: f.store.entries.get(f.recording.id),
    recordingId: f.recording.id,
    bytes: f.recording.bytes,
    requestedFormat: 'wav',
    directory: f.outboxPath,
  };
  assert.equal((await publishCompletion(value)).duplicate, true);
  const destination = path.join(f.outboxPath, `${f.recording.id}.completed.json`);
  await fs.writeFile(
    destination,
    JSON.stringify({ ...(await manifestFor(f)), eventType: 'other' }),
  );
  await assert.rejects(publishCompletion(value), /拒绝覆盖/);
  assert.equal((await manifestFor(f)).eventType, 'other');
});

test('truncated or inconsistent WAV headers are not labeled supported PCM; unknown codec stays null', () => {
  const wave = Buffer.from(
    encodeWave({
      numberOfChannels: 1,
      sampleRate: 16000,
      length: 8,
      getChannelData: () => new Float32Array(8),
    }),
  );
  assert.equal(inspectAudio(wave.subarray(0, 45)).codec, null);
  const invalidRate = Buffer.from(wave);
  invalidRate.writeUInt32LE(1, 28);
  assert.equal(inspectAudio(invalidRate).codec, null);
  assert.equal(inspectAudio(Buffer.from('garbage.wav')).container, 'unknown');
  assert.equal(inspectAudio(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])).container, 'unknown');
});

test('the standalone protocol example and embedded JSON agree with real synthetic PCM metadata and hash', async () => {
  const { createHash } = require('node:crypto');
  const example = JSON.parse(
    await fs.readFile(path.join(__dirname, '../docs/examples/recording.completed.v1.json'), 'utf8'),
  );
  const doc = await fs.readFile(path.join(__dirname, '../docs/DSH_HANDOFF.md'), 'utf8');
  const examples = [...doc.matchAll(/```json\n([\s\S]*?)\n```/g)].map((match) =>
    JSON.parse(match[1]),
  );
  assert.deepEqual(
    examples.find((value) => value.eventType === 'recording.completed'),
    example,
  );
  const bytes = Buffer.from(
    encodeWave({
      numberOfChannels: 1,
      sampleRate: 16000,
      length: 16000,
      getChannelData: () => new Float32Array(16000),
    }),
  );
  for (const [key, value] of Object.entries(inspectAudio(bytes))) {
    assert.equal(example.audio[key], value);
  }
  assert.equal(example.audio.byteLength, bytes.length);
  assert.equal(example.audio.sha256, createHash('sha256').update(bytes).digest('hex'));
});
