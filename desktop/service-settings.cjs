'use strict';

const { ServiceConfig } = require('./service-config.cjs');

let current = null;

async function initializeServiceSettings(directory, storage) {
  current = await new ServiceConfig(directory, storage).load();
  return current;
}

function serviceStore() {
  if (!current) {
    throw new Error('请在“服务配置”中填写 API Key 后再使用。');
  }
  return current;
}

function researchKey() {
  return serviceStore().read().dashscopeKey;
}

function modelConfiguration() {
  const value = serviceStore().read();
  if (!value.modelKey) {
    throw new Error('请在“服务配置”中填写文档模型 API Key 后再使用。');
  }
  return {
    endpoint: value.baseUrl + '/chat/completions',
    key: value.modelKey,
    model: value.model,
    provider: value.provider === 'deepseek' ? 'DeepSeek' : '公司中转站',
    ...(value.provider === 'deepseek' ? { thinking: { type: 'disabled' } } : {}),
  };
}

function serviceConfiguration() {
  return { cloud: modelConfiguration(), asrKey: researchKey() };
}

module.exports = {
  initializeServiceSettings,
  serviceStore,
  researchKey,
  modelConfiguration,
  serviceConfiguration,
};
