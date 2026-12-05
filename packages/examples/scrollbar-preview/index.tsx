// Scrollbar variants on a real terminal — feel the bar against real content.
//   npm run scrollbar-preview          (from the repo root)
//
// A throwaway preview for deciding the scrollbar's look: the shipped bar is
// preset 1 ("today"), preset 2 is the same bar with a dimmed thumb. Keys are
// listed in the help bar; q quits. See app.tsx for what is being previewed.
import React from 'react';
import { render } from '@flowtty/react';
import { TtyBackend } from '@flowtty/tty-backend';
import { App } from './app.js';

const app = await render(<App />, new TtyBackend());
await app.waitUntilExit();
