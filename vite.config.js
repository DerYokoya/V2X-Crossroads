import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works on GitHub Pages under /<repo>/ (M7-05).
  base: './',
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
  },
});
