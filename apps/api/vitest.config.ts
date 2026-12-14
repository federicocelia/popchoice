import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',

    clearMocks: true,

    include: ['src/**/*.test.ts'],

    coverage: {
      provider: 'v8',

      enabled: true,

      reporter: ['text', 'html'],

      include: ['src/**/*.ts'],

      exclude: [
        '**/*.test.ts',

        // Prisma-generated code is not application logic.
        'src/generated/**',
      ],

      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
      },
    },
  },
});
