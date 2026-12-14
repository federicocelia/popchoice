import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],

  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: false,
    clearMocks: true,
    restoreMocks: true,

    coverage: {
      provider: 'v8',

      reporter: ['text', 'html', 'json'],

      include: ['src/**/*.{ts,tsx}'],

      exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/test/**', 'src/**/*.d.ts'],

      thresholds: {
        statements: 100,
        branches: 95,
        functions: 100,
        lines: 100,
        perFile: true,
      },
    },
  },
});
