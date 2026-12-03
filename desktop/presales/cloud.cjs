'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');

const { organizerConfig, readWindowsOrganizerEnvironment } = require('../task-actions.cjs');

function userVariable(key) {
  if (process.platform !== 'win32') {
    return process.env[key];
  }
  const { stdout, status } = spawnSync(
    path.join(process.env.SystemRoot, 'System32', 'reg.exe'),
    ['query', 'HKCU\\Environment', '/v', key],
    { encoding: 'utf8', windowsHide: true, timeout: 2000 },
  );
  const found = status === 0 && stdout.match(/REG_(?:EXPAND_)?SZ\s+([^\r\n]+)/);
  return found ? found[1].trim() : process.env[key];
}

function serviceConfiguration() {
  const env = {
    ...process.env,
    ...readWindowsOrganizerEnvironment(),
    DEEPSEEK_API_KEY: userVariable('DEEPSEEK_API_KEY'),
  };
  return { cloud: organizerConfig(env), asrKey: userVariable('DASHSCOPE_API_KEY')?.trim() };
}

function researchKey() {
  return userVariable('DASHSCOPE_API_KEY')?.trim();
}

async function requestJson(messages, config, cancelSignal, request = fetch) {
  const response = await request(config.endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.any([cancelSignal, AbortSignal.timeout(90000)]),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.key },
    body: JSON.stringify({
      model: config.model,
      messages,
      response_format: { type: 'json_object' },
      stream: false,
      thinking: config.thinking,
      temperature: 0,
    }),
  });
  if (!response.ok) {
    throw new Error(`文档整理服务返回 HTTP ${response.status}，转写和旧文档已保留。`);
  }
  const choice = (await response.json()).choices?.[0];
  if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string') {
    throw new Error('文档整理没有返回完整结果，旧文档已保留。');
  }
  try {
    return JSON.parse(choice.message.content);
  } catch {
    throw new Error('文档整理返回的数据格式无效，转写与旧文档已保留。');
  }
}

async function transcribeChunk(filename, apiKey, signal, request = fetch) {
  if (!apiKey) {
    throw new Error('请配置百炼语音识别密钥后继续处理，原录音已保留。');
  }
  const audio = (await fs.readFile(filename)).toString('base64');
  const response = await request(
    'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify({
        model: 'qwen3-asr-flash',
        stream: false,
        asr_options: { enable_itn: false },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'input_audio', input_audio: { data: 'data:audio/wav;base64,' + audio } },
            ],
          },
        ],
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`语音识别返回 HTTP ${response.status}，请检查服务配置后继续处理。`);
  }
  const choice = (await response.json()).choices?.[0];
  if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string') {
    throw new Error('语音识别结果不完整，请继续处理。');
  }
  return choice.message.content;
}

module.exports = { serviceConfiguration, researchKey, requestJson, transcribeChunk };
