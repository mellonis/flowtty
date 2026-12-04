// The worked case in a real terminal. Everything scene-shaped lives in
// `scene.tsx`; this file supplies only the host: a TTY, a composer and a timer.
//   npm run compose-simulator      (from the repo root)
import React from 'react';
import { TtyBackend } from '@flowtty/tty-backend';
import { createComposer } from '@flowtty/compose';
import { createToastStore, mountSimulator, TOAST_MESSAGES } from './scene.js';

const backend = new TtyBackend(process.stdout, process.stdin, { mouse: true });
const composer = createComposer(backend);
const toasts = createToastStore(4);
const simulator = await mountSimulator(composer, backend.size(), toasts);

let nextToast = 0;
const timer = setInterval(() => {
  toasts.push(TOAST_MESSAGES[nextToast % TOAST_MESSAGES.length]!);
  nextToast += 1;
}, 2500);

process.on('exit', () => {
  clearInterval(timer);
  simulator.dispose();
});
