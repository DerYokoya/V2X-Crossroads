import js from '@eslint/js';
import globals from 'globals';

// Folders that must run in plain Node: no Three.js, no DOM, no nondeterminism.
const HEADLESS = [
  'src/sim/**/*.js',
  'src/agents/**/*.js',
  'src/v2x/**/*.js',
  'src/policy/**/*.js',
  'src/metrics/**/*.js',
];

export default [
  { ignores: ['dist/**', 'node_modules/**', 'results/**'] },
  js.configs.recommended,

  // Default for the rest of src (render, ui, entry points): browser + node.
  {
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
  },

  // Headless engine folders: Node globals only, so `document`, `window`, etc.
  // are undefined (no-undef from the recommended set flags them).
  {
    files: HEADLESS,
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['three', 'three/*'], message: 'Headless folders must not import Three.js.' },
            { group: ['**/render/**', '**/ui/**'], message: 'Headless folders must not depend on render or ui.' },
          ],
        },
      ],
      // Explicitly block browser globals even if something defines them later.
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'navigator', 'localStorage', 'requestAnimationFrame', 'cancelAnimationFrame', 'HTMLElement', 'Image', 'canvas'].map((name) => ({
          name,
          message: 'No DOM or browser APIs in headless folders.',
        })),
      ],
      // Determinism: only the seeded RNG streams, only tick-based time.
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded RNG streams (demand, behavior, network).' },
        { object: 'Date', property: 'now', message: 'No wall-clock time in the simulation. Use world.time.' },
        { object: 'performance', property: 'now', message: 'No wall-clock time in the simulation. Use world.time.' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "NewExpression[callee.name='Date']", message: 'No wall-clock time in the simulation. Use world.time.' },
      ],
    },
  },

  // Test files in headless folders may use Vitest and Node freely.
  {
    files: ['src/**/*.test.js'],
    languageOptions: { globals: { ...globals.node } },
  },
];
