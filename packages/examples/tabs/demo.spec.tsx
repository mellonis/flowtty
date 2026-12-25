// The Tabs demo mounts headlessly: the bar, the panels, and the state a hidden
// panel keeps are asserted here, so the demo cannot rot between manual runs.
import React from 'react';
import { expect, test } from 'vitest';
import { render } from '@flowtty/react';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import { App, TabsDemo } from './app.js';

test('the Tabs demo: the bar, the shown panel, and a hidden panel that keeps its state', async () => {
  const backend = new TestBackend(70, 12);
  const r = await render(<TabsDemo />, backend);
  await flushAsync(backend);
  const frame = () => backend.lastFrame;

  // The ratatui bar on the inner row (the box has a border + padding).
  const barLine = frame().split('\n').find((l) => l.includes('│ Overview │ Config │ Logs │'));
  expect(barLine, 'no tab bar in the frame').toBeDefined();
  const buf = backend.lastBuffer!;
  const barY = frame().split('\n').findIndex((l) => l.includes('│ Overview │ Config │ Logs │'));
  const barX = barLine!.indexOf('│ Overview │ Config │ Logs │');
  // The bar has focus (first focusable in its group): cyan bold separators, and
  // " Overview " at col 1 (after the separator) is inverse + bold.
  expect(buf.get(barX, barY).style).toMatchObject({ fg: 'cyan', bold: true });
  expect(buf.get(barX + 1, barY).style).toMatchObject({ inverse: true, bold: true });
  // " Config " (col 12) is dim, not inverse.
  expect(buf.get(barX + 12, barY).style.dim).toBe(true);
  expect(buf.get(barX + 12, barY).style.inverse).toBeFalsy();

  // Overview is shown, the other panels are not.
  expect(frame()).toContain('Overview panel');
  expect(frame()).not.toContain('Config panel');
  expect(frame()).toContain('active: overview');

  // → to Config: its panel shows, the field inside is reachable by Tab.
  expect(backend.press({ name: 'right' })).toBe(true);
  await flushAsync(backend);
  expect(frame()).toContain('Config panel');
  expect(frame()).not.toContain('Overview panel');
  expect(backend.press({ name: 'tab' })).toBe(true);
  await flushAsync(backend);
  backend.type('ada');
  await flushAsync(backend);
  expect(frame()).toContain('value: "ada"');

  // Away to Logs, then back: the hidden Config panel kept its field's text.
  backend.press({ name: 'mousedown', x: barX + 23, y: barY, button: 'left' });
  backend.press({ name: 'mouseup', x: barX + 23, y: barY, button: 'left' });
  await flushAsync(backend);
  expect(frame()).toContain('Logs panel');
  expect(frame()).not.toContain('Config panel');
  expect(frame()).not.toContain('"ada"');

  backend.press({ name: 'mousedown', x: barX + 14, y: barY, button: 'left' });
  backend.press({ name: 'mouseup', x: barX + 14, y: barY, button: 'left' });
  await flushAsync(backend);
  expect(frame()).toContain('Config panel');
  expect(frame()).toContain('value: "ada"');
  r.unmount();
});

test('the demo app renders and q quits', async () => {
  const backend = new TestBackend(70, 14);
  const r = await render(<App />, backend);
  await flushAsync(backend);
  expect(backend.lastFrame).toContain('│ Overview │ Config │ Logs │');
  backend.press({ name: 'q' });
  await flushAsync(backend);
  await r.waitUntilExit();
});
