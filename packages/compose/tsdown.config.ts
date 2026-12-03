import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  // Declarations come from oxc: it transforms each file on its own, with no type
  // checker, so every exported declaration carries an explicit type (TS9007 /
  // TS9010 otherwise).
  dts: { generator: 'oxc' },
  clean: true,
  // Framework-free and node-free: the composer speaks only the Backend surface.
  platform: 'neutral',
  fixedExtension: false,
});
