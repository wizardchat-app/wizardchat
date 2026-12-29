import js from '@eslint/js';
import globals from 'globals';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import logicalProperties from './eslint-rules/logical-properties.js';

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist-desktop/**',
      'target/**',
      'crates/wasm/pkg*/**',
      'apps/desktop/src-tauri/**',
      'apps/android/**/build/**',
      'apps/ios/build/**',
      '.claude/worktrees/**',
      'apps/web/src/core/rpc/api.gen.ts',
      'packages/i18n/languages.d.ts',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        projectService: true,
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
      globals: {
        ...globals.browser,
        ...globals.es2020,
        React: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      react: reactPlugin,
      'react-hooks': reactHooksPlugin,
      'jsx-a11y': jsxA11y,
    },
    settings: {
      react: { version: 'detect' },
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      ...reactPlugin.configs.recommended.rules,
      ...reactHooksPlugin.configs.recommended.rules,
      'no-undef': 'off', // TypeScript handles undefined references; no-undef causes false positives on TS types
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-deprecated': 'warn',
      ...jsxA11y.flatConfigs.recommended.rules,
      'jsx-a11y/no-autofocus': 'off',
      'jsx-a11y/anchor-is-valid': 'off',
      'jsx-a11y/click-events-have-key-events': 'off',
      'jsx-a11y/no-static-element-interactions': 'off',
      'jsx-a11y/no-noninteractive-element-interactions': 'off',
      'jsx-a11y/media-has-caption': 'off',
      'jsx-a11y/no-noninteractive-tabindex': [
        'error',
        { roles: ['group', 'option', 'radio', 'button', 'link'], allowExpressionValues: true },
      ],
    },
  },
  // Vanilla Extract guard
  // style(), globalStyle(), keyframes() etc. must ONLY be called inside *.css.ts
  // files. Calling them from *.tsx causes a runtime crash in Vite dev mode because
  // @vanilla-extract/css checks getFileScope() and throws when there is no file
  // scope registered (which only exists during the VE build-time transform).
  {
    files: ['**/*.tsx', '**/*.ts'],
    ignores: ['**/*.css.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@vanilla-extract/css',
              importNames: [
                'style',
                'globalStyle',
                'keyframes',
                'createVar',
                'fallbackVar',
                'assignVars',
                'createTheme',
                'createGlobalTheme',
                'createThemeContract',
                'recipe',
                'styleVariants',
                'composeStyles',
              ],
              message:
                'Vanilla Extract style helpers must only be used inside *.css.ts files. ' +
                'Create a sibling MyComponent.css.ts and import the class names from there.',
            },
            {
              name: '@phosphor-icons/react',
              importNames: [
                'ArrowBendDownRightIcon',
                'ArrowBendUpLeftIcon',
                'ArrowBendUpRightIcon',
                'ArrowLeftIcon',
                'ArrowRightIcon',
                'ArrowSquareInIcon',
                'ArrowSquareOutIcon',
                'CaretDoubleLeftIcon',
                'CaretDoubleRightIcon',
                'CaretLeftIcon',
                'CaretRightIcon',
                'ListBulletsIcon',
                'ListNumbersIcon',
                'PaperPlaneRightIcon',
                'PaperPlaneTiltIcon',
                'SignInIcon',
                'SignOutIcon',
              ],
              message:
                'Directional icons must mirror in right-to-left languages: import them from @/app/components/icons/directional.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/src/app/components/icons/directional.tsx'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['apps/web/src/**/*.css.ts'],
    plugins: { rtl: { rules: { 'logical-properties': logicalProperties } } },
    rules: { 'rtl/logical-properties': 'error' },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.es2020,
        ...globals.node,
      },
    },
  },
];
