import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@shared': path.resolve(import.meta.dirname, '../shared') } },
  test: {
    globalSetup: './tests/mongo.ts', fileParallelism: false, testTimeout: 30_000, hookTimeout: 60_000, include: ['tests/**/*.test.ts'],
    env: { NODE_ENV: 'test', RATE_LIMIT: 'off', JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-1234', CRON_SECRET: 'test-cron-secret-1234' },
  },
});
