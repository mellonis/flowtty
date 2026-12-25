// The ProgressBar styles demo on a real terminal — a visual check of the
// `styles` map (`filled`, `empty`, `percent`) on <ProgressBar>.
//   npm run progress-bar          (from the repo root)
//
// Keys: q quits. The value loops 50 → 100 → 0 → 50 % so the bar moves.
import React from 'react';
import { render } from '@flowtty/react';
import { TtyBackend } from '@flowtty/tty-backend';
import { App } from './app.js';

const app = await render(<App />, new TtyBackend());
await app.waitUntilExit();
