'use strict';

const { open } = require('node:fs/promises');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');

class QueueReceipt {
  constructor(file, offset, threadId, clientId, skipFirst) {
    Object.assign(this, { file, offset, threadId, clientId, skipFirst });
    this.decoder = new StringDecoder('utf8');
    this.fragments = [];
    this.buffer = Buffer.alloc(64 * 1024);
  }
  static async open(thread, clientId) {
    if (!thread.path || !path.isAbsolute(thread.path) || !thread.path.endsWith('.jsonl')) {
      return null;
    }
    const file = await open(thread.path, 'r');
    try {
      const { size } = await file.stat();
      const byte = Buffer.alloc(1);
      if (size) {
        await file.read(byte, 0, 1, size - 1);
      }
      return new QueueReceipt(file, size, thread.id, clientId, size > 0 && byte[0] !== 10);
    } catch (error) {
      await file.close();
      throw error;
    }
  }
  consume(row) {
    if (this.done || row.type !== 'event_msg') {
      return;
    }
    const p = row.payload || {};
    if (p.thread_id && p.thread_id !== this.threadId) {
      return;
    }
    if (
      p.type === 'item_completed' &&
      p.item?.type === 'UserMessage' &&
      p.item.client_id === this.clientId &&
      p.turn_id
    ) {
      this.turnId = p.turn_id;
    }
    if (!this.turnId || p.turn_id !== this.turnId) {
      return;
    }
    if (
      p.type === 'item_completed' &&
      p.item?.type === 'AgentMessage' &&
      p.item.phase === 'final_answer'
    ) {
      this.text = p.item.content?.map((x) => x.text || '').join('');
    }
    if (p.type === 'task_complete') {
      this.text = p.last_agent_message?.trim() || this.text;
      this.done = !!this.text?.trim();
    }
    if (p.type === 'turn_aborted' || p.type === 'task_failed') {
      throw Object.assign(new Error('原会话已中止本轮任务。'), { code: 'QUEUE_TURN_FAILED' });
    }
  }
  parseChunk(chunk) {
    const parts = this.decoder.write(chunk).split('\n');
    const trailing = parts.pop();
    for (const part of parts) {
      const line = this.fragments.join('') + part;
      this.fragments = [];
      if (this.skipFirst) {
        this.skipFirst = false;
        continue;
      }
      if (line.trim()) {
        this.consume(JSON.parse(line));
      }
    }
    if (trailing) {
      this.fragments.push(trailing);
    }
  }
  async read() {
    const { size } = await this.file.stat();
    if (size < this.offset) {
      throw new Error('原会话记录已切换');
    }
    while (this.offset < size && !this.done) {
      const length = Math.min(this.buffer.length, size - this.offset);
      const { bytesRead } = await this.file.read(this.buffer, 0, length, this.offset);
      if (!bytesRead) {
        break;
      }
      this.offset += bytesRead;
      this.parseChunk(this.buffer.subarray(0, bytesRead));
    }
    return this.done ? { session: this.threadId, turnId: this.turnId, reply: this.text } : null;
  }
  close() {
    return this.file.close();
  }
}
module.exports = { QueueReceipt };
