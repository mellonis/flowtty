// The preview screen mounts headlessly and the knobs work — so the file cannot
// rot between the manual runs it exists for.
import React from 'react';
import { expect, test } from 'vitest';
import { render } from '@flowtty/react';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';
import { App } from './app.js';

test('the preview renders, the strip lists every preset and the help reports the look', async () => {
  const backend = new TestBackend(96, 30);
  const r = await render(<App />, backend);
  await flushAsync(backend);
  const frame = backend.lastFrame;
  for (const s of ['scrollbar variants', '1 today', '2 dimmed', '8 braille', 'live ·']) expect(frame).toContain(s);
  // Preset 2 is the shipped glyphs with a dimmed thumb — the look this screen
  // exists to feel.
  expect(frame).toContain("thumb '█' dim · track '│' dim");
  r.unmount();
});

test('the live bar sits in the reserved column and its thumb tracks the scroll', async () => {
  const backend = new TestBackend(96, 30);
  const r = await render(<App />, backend);
  await flushAsync(backend);
  backend.press({ name: ' ' }); // stop the auto-scroll: a fixed position to read
  await flush();
  backend.press({ name: 'end' });
  await flush();
  // Pane rows are the ones framed by the live box; their last column before the
  // border is the bar. At the end of the list the thumb is on the last row and
  // the rest of the column is track.
  const pane = backend.lastFrame.split('\n').filter((l) => l.startsWith('│12:'));
  expect(pane.length).toBeGreaterThan(2);
  expect(pane.at(-1)).toMatch(/█│$/);
  expect(pane[0]).toMatch(/││$/);
  r.unmount();
});

test('d flips the thumb dim and [ steps to the previous preset', async () => {
  const backend = new TestBackend(96, 30);
  const r = await render(<App />, backend);
  await flushAsync(backend);

  backend.press({ name: 'd' });
  await flush();
  expect(backend.lastFrame).toContain("thumb '█' bright");

  backend.press({ name: '[' });
  await flush();
  expect(backend.lastFrame).toContain('preset 1/8 today');
  r.unmount();
});
