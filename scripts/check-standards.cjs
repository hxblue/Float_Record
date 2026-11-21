'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { hasReferencedTask, inspectSource } = require('./inspect-source.cjs');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const EXCLUDED_DIRECTORIES = new Set(['node_modules', '.git', '.codegraph', '.diagnostics']);
const TEXT_EXTENSIONS = new Set(['.cjs', '.cmd', '.css', '.html', '.js', '.json', '.md', '.svg']);
const SOURCE_EXTENSIONS = new Set(['.cjs', '.js']);

const FILE_LIMITS = Object.freeze({
  productionTarget: 250,
  productionReview: 350,
  productionHard: 500,
  testTarget: 400,
  testHard: 500,
});

function normalizeRelative(filePath, root = PROJECT_ROOT) {
  return path.relative(root, filePath).split(path.sep).join('/');
}

function listFiles(directory, result = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && EXCLUDED_DIRECTORIES.has(entry.name)) {
      continue;
    }

    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      listFiles(entryPath, result);
    } else if (entry.isFile() && TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      result.push(entryPath);
    }
  }
  return result;
}

function countLines(content) {
  if (content.length === 0) {
    return 0;
  }
  return content.split(/\r?\n/).length - (content.endsWith('\n') ? 1 : 0);
}

function inspectFile(relativePath, content) {
  const errors = [];
  const warnings = [];
  const extension = path.extname(relativePath).toLowerCase();
  const lines = content.split(/\r?\n/);

  if (content.includes('\t') && extension !== '.cmd') {
    errors.push('包含制表符；使用 2 个空格缩进');
  }
  if (lines.some((line) => /[ \t]+$/.test(line)) && extension !== '.md') {
    errors.push('包含行尾空白');
  }
  if (content.length > 0 && !content.endsWith('\n')) {
    errors.push('文件末尾缺少换行');
  }

  if (!SOURCE_EXTENSIONS.has(extension)) {
    return { errors, warnings };
  }
  if (content.includes('\r')) {
    errors.push('源码必须使用 LF 行尾');
  }
  errors.push(...inspectSource(relativePath, content));
  const lineCount = countLines(content);
  const isTest = relativePath.startsWith('tests/');
  const hardLimit = isTest ? FILE_LIMITS.testHard : FILE_LIMITS.productionHard;
  const reviewLimit = isTest ? FILE_LIMITS.testTarget : FILE_LIMITS.productionReview;

  if (lineCount > hardLimit) {
    errors.push(`文件为 ${lineCount} 行，超过 ${hardLimit} 行硬上限`);
  } else if (lineCount > reviewLimit) {
    warnings.push(`文件为 ${lineCount} 行，超过 ${reviewLimit} 行评审阈值`);
  }

  return { errors, warnings };
}

function inspectProject(root = PROJECT_ROOT) {
  const errors = [];
  const warnings = [];

  for (const filePath of listFiles(root)) {
    const relativePath = normalizeRelative(filePath, root);
    const result = inspectFile(relativePath, fs.readFileSync(filePath, 'utf8'));
    errors.push(...result.errors.map((message) => `${relativePath}: ${message}`));
    warnings.push(...result.warnings.map((message) => `${relativePath}: ${message}`));
  }

  return { errors, warnings };
}

function run() {
  const result = inspectProject();
  for (const warning of result.warnings) {
    console.warn(`STANDARDS_WARNING ${warning}`);
  }
  if (result.errors.length > 0) {
    for (const error of result.errors) {
      console.error(`STANDARDS_ERROR ${error}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(
    `STANDARDS_OK checked=${listFiles(PROJECT_ROOT).length} warnings=${result.warnings.length}`,
  );
}

if (require.main === module) {
  run();
}

module.exports = {
  FILE_LIMITS,
  countLines,
  hasReferencedTask,
  inspectFile,
  inspectProject,
};
