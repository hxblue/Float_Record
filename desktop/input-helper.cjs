'use strict';

const { execFile, spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const { promisify } = require('node:util');

async function buildHelper(directory, fixtureSource) {
  const framework = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319');
  const sources = ['InputTarget.cs', 'InputBinding.cs', 'InputShortcut.cs'].map((name) =>
    path.join(__dirname, name),
  );
  if (fixtureSource) {
    sources.push(fixtureSource);
  }
  const hash = createHash('sha256');
  for (const source of sources) {
    hash.update(await fs.readFile(source));
  }
  const target = path.join(directory, 'input-' + hash.digest('hex').slice(0, 20) + '.exe');
  await fs.mkdir(directory, { recursive: true });
  try {
    await fs.access(target);
    return target;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
  const temporary = path.join(directory, randomUUID() + '.exe');
  try {
    await promisify(execFile)(
      path.join(framework, 'csc.exe'),
      [
        '/nologo',
        '/platform:x64',
        '/main:' + (fixtureSource ? 'InputProbe' : 'InputShortcut'),
        '/optimize+',
        '/reference:System.Windows.Forms.dll',
        ...['UIAutomationClient', 'UIAutomationTypes', 'WindowsBase'].map(
          (name) => '/reference:' + path.join(framework, 'WPF', name + '.dll'),
        ),
        '/out:' + temporary,
        ...sources,
      ],
      { windowsHide: true, timeout: 30000 },
    );
    await fs.rename(temporary, target);
    return target;
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

class InputHelper {
  constructor(exe, mode, event) {
    this.child = spawn(exe, [mode], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const ready = Promise.withResolvers();
    this.ready = ready.promise;
    const timer = setTimeout(() => this.close(), 8000);
    const closed = () => {
      clearTimeout(timer);
      ready.reject(new Error('无法启用输入快捷键，请检查占用或换一个键'));
      this.pending?.resolve(false);
      event(this, 'closed');
    };
    this.child.once('error', closed);
    this.child.once('exit', closed);
    this.child.stdin.on('error', () => this.close());
    readline.createInterface({ input: this.child.stdout }).on('line', (line) => {
      const [kind, id, ...details] = line.split(' ');
      if (kind === 'ready') {
        clearTimeout(timer);
        ready.resolve();
      } else if (kind === 'inserted' || kind === 'draft') {
        if (id === this.pending?.id) {
          this.pending.resolve(kind === 'inserted');
        }
      } else {
        event(this, kind, id, details);
      }
    });
  }

  command(line) {
    if (!this.child.killed && this.child.stdin.writable) {
      this.child.stdin.write(line + '\n');
    }
  }

  async fill(id, body) {
    const receipt = Promise.withResolvers();
    this.pending = { id, resolve: receipt.resolve };
    const timer = setTimeout(() => this.close(), 8000);
    try {
      this.command('fill ' + id + ' ' + Buffer.from(body, 'utf8').toString('base64'));
      return await receipt.promise;
    } finally {
      clearTimeout(timer);
      this.pending = null;
    }
  }

  close() {
    this.child.kill();
    this.pending?.resolve(false);
  }
}
module.exports = { buildHelper, InputHelper };
