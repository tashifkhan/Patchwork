const expoConfig = require('eslint-config-expo/flat');

module.exports = [
  {
    ignores: ['.expo/', 'android/', 'ios/', 'dist/', 'web-build/', 'expo-env.d.ts', 'modules/*/{android,ios}/build/'],
  },
  ...expoConfig,
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: { 'react-hooks/rule-suppression': 'error' },
  },
  {
    // The package root pulls in all 19 icon fonts, about 2.9 MB. The app uses one.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { paths: [{ name: '@expo/vector-icons', message: "Import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'." }] }],
    },
  },
  {
    // The Node-only integration script reads named environment variables at runtime.
    files: ['scripts/caldav-integration-test.mjs'],
    rules: { 'expo/no-dynamic-env-var': 'off' },
  },
];
