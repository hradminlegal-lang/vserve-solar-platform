import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@fn': fileURLToPath(new URL('../../supabase/functions', import.meta.url)) },
  },
  test: { include: ['src/**/*.test.ts', 'src/**/*.test.tsx'] },
});
