import js from '@eslint/js'
import globals from 'globals'

/** Minimal guardrails for real defects; formatting stays out of scope. */
export default [
  // src/client/*.js are concatenated fragments sharing top-level names; lint the
  // built client.js instead so cross-file uses are not reported as undefined/unused.
  { ignores: ['node_modules/**', 'docs/**', 'src/client/**'] },
  js.configs.recommended,
  {
    files: ['index.js', 'lib/**/*.js', 'scripts/**/*.mjs', 'test/**/*.mjs', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
  },
  {
    files: ['client.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: { ...globals.browser } },
  },
  {
    rules: {
      // Control-character classes are intentional sanitizers for pasted/log text.
      'no-control-regex': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
      // Dynamic code in production paths is an injection footgun; no use today.
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    // The build syntax check and Node fake-DOM test harnesses deliberately evaluate generated code.
    files: ['scripts/**/*.mjs', 'test/**/*.mjs'],
    rules: { 'no-new-func': 'off' },
  },
]
