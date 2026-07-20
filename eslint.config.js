import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'convex/_generated', 'coverage', 'node_modules'] },

  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },

  /*
    Backstop for the GM/player visibility rule (spec §2d).

    The primary defence is structural: `authedVaultQuery` type-erases `nodes`
    and `edges` out of `ctx.db`, so feature code physically cannot query them
    unfiltered. This rule catches the remaining hole — someone importing the
    raw `query`/`mutation` builders and hand-rolling a read.

    Raw access is legitimate ONLY inside convex/model/** and convex/lib/**,
    which is where the filtering itself is implemented. If you find yourself
    wanting to disable this rule in a feature file, you are about to leak GM
    secrets to players. Use `ctx.vaultDb` instead.
  */
  {
    files: ['convex/**/*.ts'],
    ignores: ['convex/model/**', 'convex/lib/**', 'convex/tests/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.property.name='query'][callee.object.property.name='db'] > Literal[value=/^(nodes|edges)$/]",
          message:
            'Unfiltered read of nodes/edges. Use ctx.vaultDb (see convex/lib/functions.ts) — a missing visibility check is a leaked GM secret, not a UX bug.',
        },
      ],
    },
  },
);
