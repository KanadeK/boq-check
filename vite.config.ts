import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/boq-check/',
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    target: ['es2022', 'chrome109', 'edge109', 'firefox115'],
    sourcemap: true,
    chunkSizeWarningLimit: 1000,
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.mjs'],
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: true,
    coverage: {
      reporter: ['text', 'json-summary'],
    },
  },
});
