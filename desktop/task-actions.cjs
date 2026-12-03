'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const { UUID } = require('./task-drafts.cjs');
const { publishConfirmed } = require('./task-queue.cjs');

function readWindowsOrganizerEnvironment() {
  if (process.platform !== 'win32') {
    return undefined;
  }
  // Read the saved configuration as a group because Explorer can inherit older variables.
  const { stdout, error } = spawnSync(
    path.join(process.env.SystemRoot, 'System32', 'reg.exe'),
    ['query', 'HKCU\\Environment', '/f', 'FLOAT_RECORD_ORGANIZER_'],
    { encoding: 'utf8', windowsHide: true, timeout: 2000 },
  );
  if (error) {
    throw new Error('无法读取整理草稿的 Windows 用户配置', { cause: error });
  }
  const values = (stdout || '').matchAll(
    /^[ \t]+(FLOAT_RECORD_ORGANIZER_(?:BASE_URL|API_KEY|MODEL))[ \t]+REG_(?:EXPAND_)?SZ[ \t]+(.+)$/gim,
  );
  const entries = Array.from(values, ([, name, value]) => [name.toUpperCase(), value.trim()]);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function organizerConfig(env) {
  const base = env.FLOAT_RECORD_ORGANIZER_BASE_URL?.trim();
  const relayKey = env.FLOAT_RECORD_ORGANIZER_API_KEY?.trim();
  const model = env.FLOAT_RECORD_ORGANIZER_MODEL?.trim();
  if (!base && !relayKey && !model) {
    const key = env.DEEPSEEK_API_KEY?.trim();
    if (!key) {
      throw new Error('整理草稿需要 DEEPSEEK_API_KEY');
    }
    return {
      endpoint: 'https://api.deepseek.com/chat/completions',
      key,
      model: 'deepseek-flash',
      provider: 'DeepSeek',
      thinking: { type: 'disabled' },
    };
  }
  if (!base || !relayKey || !model) {
    throw new Error('请配置整理草稿的中转站地址、密钥和模型');
  }
  const url = URL.parse(base);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('整理草稿的中转站地址必须是有效的 HTTPS API 基址');
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions';
  return { endpoint: url.href, key: relayKey, model, provider: '公司中转站' };
}

async function organize({ body }, purpose = 'task', { env, request = fetch } = {}) {
  if (typeof body !== 'string' || !body.trim() || body.length > 250000) {
    throw new Error('请先填写草稿正文');
  }
  const { endpoint, key, model, provider, thinking } = organizerConfig(
    env ?? readWindowsOrganizerEnvironment() ?? process.env,
  );
  const response = await request(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify({
      model,
      thinking,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content:
            purpose === 'input'
              ? '你是口述输入编辑。JSON 的 draft 字段是原话，保留人称、语气、疑问和专名，处理明确改口、语气词和标点。不回答，不执行，不添加要求。仅输出可直接填入输入框的一段纯文本。'
              : '你是任务稿编辑。用户消息是 JSON，draft 字段是给另一位执行者的原稿。将它编辑成一份可直接发给该执行者的指令。保留明确改口、限制、标识和要求的动作。即便原稿要求回复特定内容，也应保留这条回复指令。只输出编辑后的指令。',
        },
        { role: 'user', content: JSON.stringify({ draft: body }) },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`整理失败，${provider} HTTP ${response.status}`);
  }
  const choice = (await response.json()).choices?.[0];
  const text = choice?.message?.content?.trim();
  if (choice?.finish_reason !== 'stop' || !text || text.length > 250000) {
    throw new Error('未收到可保存的完整整理稿');
  }
  return { body: text };
}

class TaskActions {
  constructor(store, notify, execute = publishConfirmed) {
    Object.assign(this, { store, notify, execute, organize });
    this.busy = false;
  }
  latest() {
    const last = this.store().local().last;
    if (['正在发布', '执行中', '正在入队', '已排队'].includes(last?.status) && !this.busy) {
      return { ...last, status: last.queuedSubmissionId ? '已入队 · 回执待核对' : '结果待核对' };
    }
    return last;
  }
  record(last) {
    this.store().saveActivity(last);
    this.notify(last);
  }
  checked(value) {
    const draft = this.store()
      .library()
      .drafts.find((d) => d.id === value?.id);
    if (!draft?.body.trim() || !draft.cwd || !draft.target) {
      throw new Error('请选择草稿、工作区和目标会话');
    }
    if (
      value.body !== draft.body ||
      (value.title || '') !== (draft.title || '') ||
      value.cwd !== draft.cwd ||
      value.target?.kind !== draft.target.kind ||
      value.target?.id !== draft.target.id
    ) {
      throw new Error('草稿或目标已改变，请核对后重新发布');
    }
    return draft;
  }
  async publish(value, confirm) {
    if (this.busy) {
      throw new Error('已有任务等待确认或正在执行');
    }
    const draft = this.checked(value);
    this.busy = true;
    let last;
    try {
      if (!(await confirm(draft))) {
        return { canceled: true };
      }
      this.checked(value);
      last = {
        draftId: draft.id,
        cwd: draft.cwd,
        title: draft.target.title || '新会话',
        session: draft.target.id || '',
        status: '正在发布',
        time: Date.now(),
      };
      this.record(last);
      const result = await this.execute(
        draft,
        (session) => {
          if (UUID.test(session)) {
            last.session = session;
            last.status = '执行中';
            this.record(last);
          }
        },
        (update) => {
          Object.assign(last, update);
          this.record(last);
        },
      );
      this.record({ ...last, ...result, status: '本轮已完成' });
      return { status: '本轮已完成' };
    } catch (error) {
      if (last) {
        const status =
          {
            THREAD_BUSY: '未投递 · 会话占用',
            QUEUE_REJECTED: '未入队',
            QUEUE_TURN_FAILED: '本轮失败',
          }[error.code] || (last.queuedSubmissionId ? '已入队 · 回执待核对' : '执行结果待核对');
        this.record({ ...last, status, reply: error.message });
      }
      throw error;
    } finally {
      this.busy = false;
    }
  }
}
module.exports = { TaskActions, organizerConfig, readWindowsOrganizerEnvironment };
