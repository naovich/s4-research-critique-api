import js from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import simpleImportSort from 'eslint-plugin-simple-import-sort';

export default [
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {},
      globals: { process: 'readonly' },
    },
    plugins: { '@typescript-eslint': tseslint, 'simple-import-sort': simpleImportSort },
    rules: {
      ...tseslint.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'error',
      // TypeScript already checks undefined names, including Node globals.
      'no-undef': 'off',
      'simple-import-sort/imports': 'error',
      'simple-import-sort/exports': 'error',
    },
  },
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**'] },
];
