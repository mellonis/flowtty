// The Tabs demo on a real terminal — a visual check of <Tabs> (ratatui look) and
// its display="none" panels.
//   npm run tabs          (from the repo root)
//
// Keys: q quits. ←/→ switch tabs; Tab reaches the field in the shown panel.
import React from 'react';
import { render } from '@flowtty/react';
import { TtyBackend } from '@flowtty/tty-backend';
import { App } from './app.js';

const app = await render(<App />, new TtyBackend());
await app.waitUntilExit();
