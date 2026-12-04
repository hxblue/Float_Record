'use strict';

const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const DEFAULTS = Object.freeze({
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  dashscopeKey: '',
  modelKey: '',
  revision: 0,
});

function field(value, limit, name, optional = false) {
  if (typeof value !== 'string' || value.length > limit || /[\r\n\0]/.test(value)) {
    throw new Error(`${name}格式无效。`);
  }
  const trimmed = value.trim();
  if (!optional && !trimmed) {
    throw new Error(`请填写${name}。`);
  }
  return trimmed;
}

function normalizeConfig(value) {
  if (!['deepseek', 'compatible'].includes(value?.provider)) {
    throw new Error('请选择有效的文档模型服务。');
  }
  const url = URL.parse(field(value.baseUrl, 2048, 'API 基址'));
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('API 基址需为不含账号、密码或查询参数的 HTTPS 地址。');
  }
  if (/\/chat\/completions\/?$/.test(url.pathname)) {
    throw new Error('请填写 API 基址，例如 https://服务地址/v1，不要包含 /chat/completions。');
  }
  const baseUrl = url.href.replace(/\/+$/, '');
  if (value.provider === 'deepseek' && baseUrl !== DEFAULTS.baseUrl) {
    throw new Error('DeepSeek 使用固定官方地址，自定义地址请选择公司中转站。');
  }
  if (!Number.isSafeInteger(value.revision) || value.revision < 0) {
    throw new Error('服务配置版本无效，请重新打开配置。');
  }
  return {
    provider: value.provider,
    baseUrl,
    model: field(value.model, 120, '模型名称'),
    dashscopeKey: field(value.dashscopeKey, 4096, '百炼 API Key', true),
    modelKey: field(value.modelKey, 4096, '文档模型 API Key', true),
    revision: value.revision,
  };
}

function updateConfig(current, patch) {
  if (!patch || patch.revision !== current.revision) {
    throw new Error('服务配置已更新，请重新打开后再保存。');
  }
  const next = { ...current };
  for (const name of ['provider', 'baseUrl', 'model']) {
    if (patch[name] !== undefined) {
      next[name] = patch[name];
    }
  }
  for (const name of ['dashscopeKey', 'modelKey']) {
    const clear = 'clear' + name[0].toUpperCase() + name.slice(1);
    if (patch[clear] !== undefined && typeof patch[clear] !== 'boolean') {
      throw new Error('清除密钥选项无效。');
    }
    if (patch[name] !== undefined) {
      const key = field(patch[name], 4096, 'API Key', true);
      if (key) {
        next[name] = key;
      }
    }
    if (patch[clear]) {
      next[name] = '';
    }
  }
  const normalized = normalizeConfig(next);
  const changed =
    normalized.provider !== current.provider || normalized.baseUrl !== current.baseUrl;
  if (changed && current.modelKey && !patch.modelKey?.trim() && !patch.clearModelKey) {
    throw new Error('更换服务地址时请填写新服务的 API Key，或勾选清除原密钥。');
  }
  normalized.revision++;
  return normalized;
}

// Main owns the decrypted snapshot. A save publishes only after encrypted atomic
// replacement; the pending flag and revision reject concurrent or stale writers.
class ServiceConfig {
  constructor(directory, storage) {
    this.filename = path.join(directory, 'services.enc.json');
    this.storage = storage;
    this.value = { ...DEFAULTS };
    this.warning = '';
  }

  async load() {
    try {
      const file = JSON.parse(await fs.readFile(this.filename, 'utf8'));
      if (file.version !== 1 || typeof file.encrypted !== 'string' || !file.encrypted) {
        throw new Error('Invalid encrypted service configuration');
      }
      const decrypted = await this.storage.decryptStringAsync(
        Buffer.from(file.encrypted, 'base64'),
      );
      this.value = normalizeConfig(JSON.parse(decrypted.result));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        this.warning = '服务配置无法解密或读取，原文件已保留，请恢复备份后重启。';
      }
    }
    return this;
  }

  read() {
    if (this.warning) {
      throw new Error(this.warning);
    }
    return { ...this.value };
  }

  summary() {
    const { provider, baseUrl, model, revision, dashscopeKey, modelKey } = this.value;
    return {
      provider,
      baseUrl,
      model,
      revision,
      hasDashscopeKey: Boolean(dashscopeKey),
      hasModelKey: Boolean(modelKey),
      warning: this.warning,
    };
  }

  async save(patch) {
    if (this.pending) {
      throw new Error('正在保存服务配置，请稍候。');
    }
    const next = updateConfig(this.read(), patch);
    this.pending = true;
    const temporary = this.filename + '.' + randomUUID() + '.tmp';
    try {
      if (!(await this.storage.isAsyncEncryptionAvailable())) {
        throw new Error('系统加密暂不可用，未保存密钥，请稍后重试。');
      }
      const encrypted = await this.storage.encryptStringAsync(JSON.stringify(next));
      await fs.mkdir(path.dirname(this.filename), { recursive: true });
      await fs.writeFile(
        temporary,
        JSON.stringify({ version: 1, encrypted: encrypted.toString('base64') }),
        { flag: 'wx', mode: 0o600 },
      );
      await fs.rename(temporary, this.filename);
      this.value = next;
      return this.summary();
    } catch (error) {
      throw new Error('服务配置未保存，原配置已保留。请检查系统加密和磁盘后重试。', {
        cause: error,
      });
    } finally {
      this.pending = false;
      await fs.rm(temporary, { force: true }).catch(() => {
        // A failed temp cleanup cannot hide the original save outcome; it contains ciphertext only.
      });
    }
  }
}

module.exports = { ServiceConfig, DEFAULTS, normalizeConfig };
