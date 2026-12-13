import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'apps-script/dist/', 'node_modules/', 'n8n/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node } } },
  { files: ['loadtest/**'], languageOptions: { globals: { __ENV: 'readonly', __VU: 'readonly', __ITER: 'readonly' } } },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': ['error', { allow: ['warn', 'error', 'log'] }],
    },
  },
  {
    files: ['src/domain/**'],
    rules: {
      // Domain stays pure: no framework, database or vendor SDK imports.
      'no-restricted-imports': [
        'error',
        { patterns: ['fastify', 'pg', 'pg-boss', 'stripe', '@notionhq/*', '../adapters/*', '../http/*'] },
      ],
    },
  },
);
