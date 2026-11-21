'use strict';

const eslint = require('@eslint/js');
const globals = require('globals');

module.exports = [
  {
    ignores: ['node_modules/**', 'desktop/.diagnostics/**'],
  },
  eslint.configs.recommended,
  {
    files: ['**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: globals.node,
    },
  },
  {
    files: ['audio-codec.js', 'app.js', 'renderer/**/*.js', 'shared/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        ...globals.browser,
        module: 'readonly',
      },
    },
  },
  {
    files: ['desktop/preload.cjs'],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['**/*.js', '**/*.cjs'],
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
    rules: {
      curly: ['error', 'all'],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'max-depth': ['warn', 4],
      'max-lines-per-function': [
        'warn',
        { max: 70, skipBlankLines: true, skipComments: true, IIFEs: true },
      ],
      'max-params': ['warn', 5],
      'no-async-promise-executor': 'error',
      'no-empty': ['error', { allowEmptyCatch: false }],
      'no-promise-executor-return': 'error',
      'no-useless-catch': 'error',
      'no-var': 'error',
      'no-restricted-globals': ['error', 'name', 'event'],
      'object-shorthand': 'error',
      'prefer-const': 'error',
    },
  },
];
