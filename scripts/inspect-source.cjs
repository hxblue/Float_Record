'use strict';

const { Linter } = require('eslint');

const IPC_BOUNDARIES = Object.freeze({
  ipcRenderer: {
    files: new Set(['desktop/preload.cjs']),
    methods: new Set(['send', 'invoke', 'on']),
    message: 'ipcRenderer 调用只能出现在受信 preload 边界',
  },
  ipcMain: {
    files: new Set(['desktop/ipc-router.cjs']),
    methods: new Set(['on', 'handle']),
    message: 'ipcMain 注册只能出现在主进程 IPC 边界',
  },
});

function hasReferencedTask(comment) {
  return /(?:#[0-9]+|[A-Z][A-Z0-9]+-[0-9]+|https?:\/\/\S+)/.test(comment);
}

const boundaryRule = {
  meta: { type: 'problem', schema: [], messages: { issue: '{{message}}' } },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          for (const [index, line] of comment.value.split(/\r?\n/).entries()) {
            if (/\b(?:TODO|FIXME)\b/.test(line) && !hasReferencedTask(line)) {
              context.report({
                loc: { line: comment.loc.start.line + index, column: 0 },
                messageId: 'issue',
                data: { message: 'TODO/FIXME 缺少 issue、任务号或 URL' },
              });
            }
          }
        }
      },
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== 'MemberExpression') {
          return;
        }
        const boundary = IPC_BOUNDARIES[callee.object.name];
        const method = callee.computed ? callee.property.value : callee.property.name;
        if (boundary && boundary.methods.has(method) && !boundary.files.has(context.filename)) {
          context.report({ node, messageId: 'issue', data: { message: boundary.message } });
        }
      },
    };
  },
};

function inspectSource(relativePath, content) {
  // Parse actual syntax: protocol examples and string fixtures are not IPC calls
  // or task comments. No per-file exclusions are necessary for the checker itself.
  const messages = new Linter().verify(
    content,
    {
      languageOptions: {
        ecmaVersion: 'latest',
        sourceType: relativePath.endsWith('.cjs') ? 'commonjs' : 'script',
      },
      plugins: { discipline: { rules: { boundaries: boundaryRule } } },
      rules: { 'discipline/boundaries': 'error' },
    },
    { filename: relativePath },
  );
  return messages.map((message) => '第 ' + message.line + ' 行: ' + message.message);
}

module.exports = { hasReferencedTask, inspectSource };
