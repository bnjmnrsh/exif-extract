import js from '@eslint/js'
import { flatConfigs as importXFlatConfigs } from 'eslint-plugin-import-x'
import { configs as jsdocConfigs } from 'eslint-plugin-jsdoc'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default [
  {
    ignores: ['**/node_modules/**', '.prettierrc.cjs', 'types/**']
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  jsdocConfigs['flat/recommended-typescript-flavor-error'],
  importXFlatConfigs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.node
      }
    },
    rules: {
      '@typescript-eslint/no-unused-vars': 'error',
      'no-useless-assignment': 'error',
      'no-useless-concat': 'error',
      'no-useless-return': 'error',
      'no-var': 'error',
      'object-shorthand': 'error',
      'prefer-arrow-callback': 'error',
      'prefer-const': 'error',
      'prefer-destructuring': 'error',
      'prefer-exponentiation-operator': 'error',
      'prefer-named-capture-group': 'error',
      'prefer-regex-literals': 'error',
      'prefer-rest-params': 'error',
      'prefer-spread': 'error',
      'prefer-template': 'error',
      'require-yield': 'error',
      'sort-vars': 'error'
    }
  }
]
