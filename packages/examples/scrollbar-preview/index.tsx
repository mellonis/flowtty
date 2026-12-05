// Scrollbar variants on a real terminal — the screen that chose the shipped
// look.
//   npm run scrollbar-preview          (from the repo root)
//
// A throwaway preview built to decide the scrollbar's look: preset 2
// ("dimmed") is what `<ScrollBox scrollbar>` now draws by default, and preset 1
// ("today") is the bar it replaced. Keys are listed in the help bar; q quits.
// See app.tsx for what is on screen.
import React from 'react';
import { render } from '@flowtty/react';
import { TtyBackend } from '@flowtty/tty-backend';
import { App } from './app.js';

const app = await render(<App />, new TtyBackend());
await app.waitUntilExit();
