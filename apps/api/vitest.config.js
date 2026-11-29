import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The integration test files share one database. Running them at the same time
    // would let one file change rows while another is counting or reading them.
    fileParallelism: false,
  },
});
