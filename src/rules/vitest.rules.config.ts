import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/domain/domain.test.ts', 'src/rules/rules.test.ts'],
  },
});
