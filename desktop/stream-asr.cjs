'use strict';

const { randomUUID } = require('node:crypto');

const { researchKey } = require('./service-settings.cjs');

// Same wire protocol as the HJ prototype. One instance owns one segment and its deadlines.
class SpeechSegment {
  constructor(socket, report) {
    this.socket = socket;
    this.report = report;
    this.taskId = randomUUID().replaceAll('-', '');
    this.phase = 'starting';
    this.started = Promise.withResolvers();
    this.ready = this.started.promise;
    this.done = Promise.withResolvers();
    this.done.promise.catch(() => undefined);
    this.sentences = new Map();
    this.timer = setTimeout(() => this.fail('转写连接超时'), 15000);
    socket.onopen = () =>
      this.command('run-task', {
        task_group: 'audio',
        task: 'asr',
        function: 'recognition',
        model: 'paraformer-realtime-v2',
        parameters: { format: 'pcm', sample_rate: 16000 },
        input: {},
      });
    socket.onmessage = this.onMessage;
    socket.onerror = () => this.fail('转写连接失败，请检查网络、地域及密钥');
    socket.onclose = () => this.fail('转写连接中断，已收字幕可保留');
  }
  command(action, payload) {
    this.socket.send(
      JSON.stringify({ header: { action, task_id: this.taskId, streaming: 'duplex' }, payload }),
    );
  }
  fail(message) {
    if (this.phase === 'closed') {
      return;
    }
    this.phase = 'closed';
    clearTimeout(this.timer);
    const error = new Error(message);
    this.started.reject(error);
    this.done.reject(error);
    this.report({ error: message });
    this.socket.close();
  }
  onMessage = ({ data }) => {
    try {
      const { header, payload } = JSON.parse(data);
      if (header.task_id !== this.taskId || this.phase === 'closed') {
        return;
      }
      if (header.event === 'task-started') {
        clearTimeout(this.timer);
        this.phase = 'listening';
        this.started.resolve();
      } else if (header.event === 'result-generated') {
        const sentence = payload.output.sentence;
        if (sentence.text) {
          if (sentence.sentence_end) {
            this.sentences.set(sentence.begin_time, sentence.text);
          }
          this.report({
            final: [...this.sentences.values()].join(''),
            partial: sentence.sentence_end ? '' : sentence.text,
          });
        }
      } else if (header.event === 'task-finished' && this.phase === 'finishing') {
        this.phase = 'closed';
        clearTimeout(this.timer);
        this.done.resolve([...this.sentences.values()].join(''));
        this.socket.close();
      } else if (header.event === 'task-failed') {
        this.fail('转写失败：' + header.error_code);
      }
    } catch (error) {
      this.fail('转写响应异常：' + error.message);
    }
  };
  push(bytes) {
    if (this.phase === 'listening') {
      this.socket.send(bytes);
    }
  }
  finish() {
    if (this.phase === 'listening') {
      this.phase = 'finishing';
      this.timer = setTimeout(() => this.fail('收尾超时，尾句可能不完整'), 12000);
      this.command('finish-task', { input: {} });
    }
    return this.done.promise;
  }
  cancel() {
    this.fail('转写已取消');
  }
}

function streamAsr(
  report,
  connect = (url, options) => new WebSocket(url, options),
  key = researchKey(),
) {
  if (!key) {
    throw new Error('请在“服务配置”中填写北京地域百炼 API Key，再试口述');
  }
  return new SpeechSegment(
    connect('wss://dashscope.aliyuncs.com/api-ws/v1/inference', {
      headers: { Authorization: 'Bearer ' + key },
    }),
    report,
  );
}
module.exports = { streamAsr, SpeechSegment };
