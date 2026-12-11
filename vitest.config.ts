import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Resolve @flowtty/* package names to their source entrypoints. Mirrors the
// `paths` mapping in tsconfig.base.json so vitest can run tests across the
// workspace without requiring a prior `npm run build`.
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  // `exclude` REPLACES vitest's defaults, so they are named here too. The
  // last one is a nested git worktree the team keeps beside the checkout
  // (`.worktrees/<branch>`): its copies of every spec would run a second time
  // against the wrong sources — a stale tree doubling the suite.
  test: {
    globals: true,
    environment: 'node',
    exclude: ['**/node_modules/**', '**/dist/**', '**/.worktrees/**'],
  },
  resolve: {
    alias: {
      '@flowtty/core/host':    here('./packages/core/src/host/index.ts'),
      '@flowtty/core/testing': here('./packages/core/src/testing/index.ts'),
      '@flowtty/core':         here('./packages/core/src/index.ts'),
      '@flowtty/compose':      here('./packages/compose/src/index.ts'),
      '@flowtty/react':        here('./packages/react/src/index.ts'),
      '@flowtty/tty-backend':  here('./packages/tty-backend/src/index.ts'),
      '@flowtty/inline-tty-backend': here('./packages/inline-tty-backend/src/index.ts'),
    },
  },
});
