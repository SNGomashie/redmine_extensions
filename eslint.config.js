// ESLint flat config: recommended + type-checked rules, plus bans on HTML-string sinks and dynamic code.
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const htmlSink = 'Build nodes with h() and set textContent instead.';
const HTML_SINKS = '/^(innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|createContextualFragment|srcdoc)$/';

export default tseslint.config(
  {
    ignores: ['dist/', 'tmp/', 'node_modules/', 'test-results/', 'playwright-report/'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node, chrome: 'readonly' },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'off',
      '@typescript-eslint/no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-properties': [
        'error',
        { object: 'document', property: 'write', message: htmlSink },
        { object: 'document', property: 'writeln', message: htmlSink },
      ],
      // HTML-string sinks by name: member access, object keys, quoted and template-literal keys.
      'no-restricted-syntax': [
        'error',
        { selector: `Identifier[name=${HTML_SINKS}]`, message: htmlSink },
        { selector: `Literal[value=${HTML_SINKS}]`, message: htmlSink },
        { selector: `TemplateElement[value.raw=${HTML_SINKS}]`, message: htmlSink },
        { selector: "NewExpression[callee.name='Function']", message: 'No dynamic code (new Function).' },
        { selector: "CallExpression[callee.name='eval']", message: 'No eval.' },
      ],
    },
  },
);
