'use strict';

const assert = require('node:assert/strict');
const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { ServiceConfig } = require('../desktop/service-config.cjs');
const {
  initializeServiceSettings,
  modelConfiguration,
  researchKey,
  serviceConfiguration,
} = require('../desktop/service-settings.cjs');
const { TaskActions } = require('../desktop/task-actions.cjs');

function storage() {
  const key = randomBytes(32);
  return {
    isAsyncEncryptionAvailable: async () => true,
    async encryptStringAsync(value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
    },
    async decryptStringAsync(bytes) {
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return {
        result: Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString(
          'utf8',
        ),
      };
    },
  };
}

async function fixture(context) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'float-services-'));
  context.after(async () => {
    assert.equal(path.dirname(directory), os.tmpdir());
    assert(path.basename(directory).startsWith('float-services-'));
    await fs.rm(directory, { recursive: true, force: true });
  });
  const encryption = storage();
  const config = await new ServiceConfig(directory, encryption).load();
  return { directory, encryption, config };
}

test('service keys persist encrypted, reopen correctly, and never appear in the page summary', async (context) => {
  const { directory, encryption, config } = await fixture(context);
  assert.equal(config.summary().hasDashscopeKey, false);
  const summary = await config.save({
    revision: 0,
    dashscopeKey: 'synthetic-asr-key',
    modelKey: 'synthetic-model-key',
  });
  assert.equal(summary.hasDashscopeKey, true);
  assert.equal(summary.hasModelKey, true);
  assert(!JSON.stringify(summary).includes('synthetic-'));
  const disk = await fs.readFile(config.filename, 'utf8');
  assert(!disk.includes('synthetic-'));
  const reopened = await new ServiceConfig(directory, encryption).load();
  assert.equal(reopened.read().dashscopeKey, 'synthetic-asr-key');
  assert.equal(reopened.read().modelKey, 'synthetic-model-key');
  assert.equal(reopened.read().revision, 1);
});

test('empty fields retain saved keys, explicit clearing removes them, and stale writers are rejected', async (context) => {
  const { config } = await fixture(context);
  await config.save({ revision: 0, dashscopeKey: 'synthetic-asr', modelKey: 'synthetic-model' });
  await config.save({ revision: 1, dashscopeKey: '', modelKey: '' });
  assert.equal(config.read().modelKey, 'synthetic-model');
  await assert.rejects(config.save({ revision: 1, modelKey: 'obsolete' }), /配置已更新/);
  await assert.rejects(config.save({ revision: 2, clearModelKey: 'true' }), /清除密钥/);
  await config.save({ revision: 2, clearDashscopeKey: true, clearModelKey: true });
  assert.equal(config.summary().hasDashscopeKey, false);
  assert.equal(config.summary().hasModelKey, false);
});

test('a provider or endpoint change cannot reuse another service key; invalid URLs do not alter configuration', async (context) => {
  const { config } = await fixture(context);
  await config.save({ revision: 0, modelKey: 'official-key' });
  const compatible = {
    revision: 1,
    provider: 'compatible',
    baseUrl: 'https://relay.example/v1',
    model: 'company-model',
  };
  await assert.rejects(config.save(compatible), /新服务的 API Key/);
  for (const baseUrl of [
    'http://relay.example',
    'https://user:pass@relay.example',
    'https://relay.example/?key=secret',
    'https://relay.example/v1/chat/completions',
  ]) {
    await assert.rejects(
      config.save({ ...compatible, baseUrl, modelKey: 'new-key' }),
      /HTTPS|基址/,
    );
  }
  await config.save({ ...compatible, modelKey: 'company-key' });
  assert.equal(config.read().modelKey, 'company-key');
  assert.equal(config.read().baseUrl, 'https://relay.example/v1');
});

test('encryption, unavailable storage and failed atomic replacement preserve prior configuration', async (context) => {
  const { config, encryption } = await fixture(context);
  await config.save({ revision: 0, dashscopeKey: 'synthetic-old' });
  const original = await fs.readFile(config.filename, 'utf8');
  const encrypt = encryption.encryptStringAsync;
  encryption.encryptStringAsync = async () => {
    throw new Error('synthetic-secret must stay private');
  };
  await assert.rejects(config.save({ revision: 1, dashscopeKey: 'new-key' }), /原配置已保留/);
  encryption.isAsyncEncryptionAvailable = async () => false;
  await assert.rejects(config.save({ revision: 1, clearDashscopeKey: true }), /原配置已保留/);
  encryption.isAsyncEncryptionAvailable = async () => true;
  encryption.encryptStringAsync = encrypt;
  const rename = fs.rename;
  fs.rename = async () => {
    throw new Error('synthetic disk failure');
  };
  try {
    await assert.rejects(config.save({ revision: 1, dashscopeKey: 'new-key' }), /原配置已保留/);
  } finally {
    fs.rename = rename;
  }
  assert.equal(config.read().dashscopeKey, 'synthetic-old');
  assert.equal(await fs.readFile(config.filename, 'utf8'), original);
});

test('concurrent saves reject a second writer before encryption finishes', async (context) => {
  const { config, encryption } = await fixture(context);
  const deferred = Promise.withResolvers();
  const encrypt = encryption.encryptStringAsync;
  encryption.encryptStringAsync = async (value) => {
    await deferred.promise;
    return encrypt(value);
  };
  const first = config.save({ revision: 0, modelKey: 'synthetic-first' });
  await assert.rejects(config.save({ revision: 0, modelKey: 'synthetic-second' }), /正在保存/);
  deferred.resolve();
  await first;
  assert.equal(config.read().modelKey, 'synthetic-first');
});

test('an unreadable encrypted archive blocks writes without replacing the original file', async (context) => {
  const { directory, encryption, config } = await fixture(context);
  await fs.writeFile(config.filename, '{broken');
  const reopened = await new ServiceConfig(directory, encryption).load();
  assert.match(reopened.summary().warning, /原文件已保留/);
  await assert.rejects(reopened.save({ revision: 0, modelKey: 'synthetic' }), /原文件已保留/);
  assert.equal(await fs.readFile(config.filename, 'utf8'), '{broken');
});

test('research, document and task services share app settings and ignore API key environment variables', async (context) => {
  const { directory, encryption } = await fixture(context);
  const previous = process.env.DASHSCOPE_API_KEY;
  const previousModel = process.env.DEEPSEEK_API_KEY;
  process.env.DASHSCOPE_API_KEY = 'environment-key-must-not-be-used';
  process.env.DEEPSEEK_API_KEY = 'environment-model-must-not-be-used';
  context.after(() => {
    if (previous === undefined) {
      delete process.env.DASHSCOPE_API_KEY;
    } else {
      process.env.DASHSCOPE_API_KEY = previous;
    }
    if (previousModel === undefined) {
      delete process.env.DEEPSEEK_API_KEY;
    } else {
      process.env.DEEPSEEK_API_KEY = previousModel;
    }
  });
  const config = await initializeServiceSettings(directory, encryption);
  assert.equal(researchKey(), '');
  assert.throws(modelConfiguration, /服务配置/);
  const actions = new TaskActions(
    () => {},
    () => {},
  );
  await assert.rejects(
    actions.organize({ body: '未配置时不发送' }, 'task', {
      request: () => assert.fail('must not use environment credentials'),
    }),
    /服务配置/,
  );
  await config.save({ revision: 0, dashscopeKey: 'app-asr-key', modelKey: 'app-model-key' });
  const snapshot = serviceConfiguration();
  assert.equal(snapshot.asrKey, 'app-asr-key');
  assert.equal(snapshot.cloud.key, 'app-model-key');
  await config.save({
    revision: 1,
    provider: 'compatible',
    baseUrl: 'https://relay.example/v1',
    model: 'custom',
    modelKey: 'app-relay-key',
  });
  assert.equal(snapshot.cloud.key, 'app-model-key');
  assert.equal(modelConfiguration().endpoint, 'https://relay.example/v1/chat/completions');
  const result = await actions.organize({ body: '合成草稿' }, 'task', {
    request: async (url, options) => {
      assert.equal(url, modelConfiguration().endpoint);
      assert.equal(options.headers.Authorization, 'Bearer app-relay-key');
      assert.equal(JSON.parse(options.body).model, 'custom');
      return {
        ok: true,
        json: async () => ({
          choices: [{ finish_reason: 'stop', message: { content: '合成整理' } }],
        }),
      };
    },
  });
  assert.equal(result.body, '合成整理');
});
