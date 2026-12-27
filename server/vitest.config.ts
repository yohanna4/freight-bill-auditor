import { defineConfig } from 'vitest/config';

// Tests of one part are beside it in src. Tests of a whole story or the whole server are in test.
export default defineConfig({
  test: { include: ['src/**/*.spec.ts', 'test/**/*.test.ts', 'test/**/*.e2e-spec.ts'] },
});
