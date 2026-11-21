'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const EXCLUDED_DIRECTORIES = new Set(['node_modules', '.git', '.codegraph', '.diagnostics']);
const SOURCE_EXTENSIONS = new Set(['.cjs', '.js']);

function listSourceFiles(directory, result = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && EXCLUDED_DIRECTORIES.has(entry.name)) {
      continue;
    }

    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      listSourceFiles(entryPath, result);
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      result.push(entryPath);
    }
  }
  return result;
}

function run() {
  const files = listSourceFiles(PROJECT_ROOT).sort();
  for (const filePath of files) {
    const result = spawnSync(process.execPath, ['--check', filePath], {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
    });
    if (result.status !== 0) {
      process.stderr.write(result.stderr || result.stdout);
      process.exitCode = result.status || 1;
      return;
    }
  }
  console.log(`SYNTAX_OK checked=${files.length}`);
}

if (require.main === module) {
  run();
}

module.exports = { listSourceFiles };
