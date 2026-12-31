import os from 'node:os';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/epubcheck/*.test.ts'],
    globalSetup: ['tests/epubcheck/global-setup.ts'],
    testTimeout: 60_000,
    // Each JVM uses multiple cores by itself
    maxConcurrency: Math.max(
      1,
      Math.min(4, Math.floor(os.availableParallelism() / 2)),
    ),
  },
});
