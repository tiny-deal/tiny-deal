// SPDX-License-Identifier: AGPL-3.0-or-later
// @ts-check
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * The rules that earn their place here are the ones this codebase has actually
 * been bitten by: effect dependencies and effect ordering. Everything else is
 * the recommended baseline, kept quiet so a real finding stands out.
 */
export default tseslint.config(
  { ignores: ['dist/', 'dist-lambda/', 'dist-live/', 'node_modules/', 'scripts/smoke/out/', '.claude/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.worker },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // A wrong dependency array is how the deal flash and the drawn-card
      // teleport both got in. Treat it as an error, and justify each exception.
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // The compute stack's status function: CommonJS, as Lambda's Node runtime loads it.
    files: ['infra/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // The rooms API and the CLIs run in node, not a browser.
    files: ['src/rooms/**/*.ts', 'src/cli/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
  },
);
