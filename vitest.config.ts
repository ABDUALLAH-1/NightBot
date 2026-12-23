import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@nightbot/shared': path.resolve(__dirname, 'shared/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: [
      'deploy/__tests__/**/*.test.ts',
      'shared/src/__tests__/**/*.test.ts',
      'server/src/__tests__/**/*.test.ts',
      'web/src/__tests__/**/*.test.ts',
    ],
  },
});
