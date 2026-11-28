import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

const NO_HTML = 'Text from the server must never be rendered as HTML.'
const NO_STORAGE = 'Keep tokens and server data in memory only.'

export default defineConfig(
  { ignores: ['dist'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/test/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]', message: NO_HTML },
        { selector: 'Property[key.name="dangerouslySetInnerHTML"]', message: NO_HTML },
        { selector: 'MemberExpression[property.name=/^(inner|outer)HTML$/]', message: NO_HTML },
        { selector: 'MemberExpression[property.name=/^(local|session)Storage$/]', message: NO_STORAGE },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: NO_STORAGE },
        { name: 'sessionStorage', message: NO_STORAGE },
      ],
    },
  },
)
