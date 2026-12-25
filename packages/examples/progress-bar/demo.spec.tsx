// The ProgressBar demo mounts headlessly: every row it shows is asserted here,
// so the demo cannot rot between the manual runs it exists for.
import React from 'react';
import { expect, test } from 'vitest';
import { render } from '@flowtty/react';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import { App, ProgressBarDemo } from './app.js';

test('the ProgressBar demo renders every prop configuration', async () => {
  const backend = new TestBackend(80, 20);
  const r = await render(<ProgressBarDemo value={0.42} />, backend);
  await flushAsync(backend);
  const rows = backend.lastFrame.split('\n');
  const buf = backend.lastBuffer!;
  // The bar line of the row whose code line contains `code`.
  const barOf = (code: string) => {
    const y = rows.findIndex((l) => l.includes(code));
    expect(y, `no code line for ${code}`).toBeGreaterThan(0);
    const line = rows[y - 1]!;
    const x0 = line.indexOf('█');          // the bar starts after the border + padding
    const x1 = line.lastIndexOf('░');      // and ends at the last empty cell
    expect(x0, `no bar over ${code}`).toBeGreaterThan(0);
    return { y: y - 1, line, x0, x1 };
  };

  // 1 — default: 30 cells, 42% → 13 filled; filled in the surrounding ink, empty dim.
  const plain = barOf('no styles');
  expect(plain.line).toContain('█'.repeat(13) + '░'.repeat(17));
  expect(buf.get(plain.x0, plain.y).style).toEqual({});
  expect(buf.get(plain.x1, plain.y).style).toEqual({ dim: true });

  // 2 — filled: cyan ink on the filled cells, the empty ones left dim.
  const filled = barOf("styles={{ filled: 'cyan' }}");
  expect(buf.get(filled.x0, filled.y).style).toMatchObject({ fg: 'cyan' });
  expect(buf.get(filled.x1, filled.y).style).toEqual({ dim: true });

  // 3 — filled + empty: the empty cells take #444444 and keep their dim.
  const both = barOf("styles={{ filled: 'cyan', empty: { color: '#444444', dim: true } }}");
  expect(buf.get(both.x0, both.y).style).toMatchObject({ fg: 'cyan' });
  expect(buf.get(both.x1, both.y).style).toMatchObject({ fg: '#444444', dim: true });

  // 4 — a whole TextStyle per role: bold green filled, gray empty.
  const text = barOf("styles={{ filled: { bold: true, color: 'green' }, empty: 'gray' }}");
  expect(buf.get(text.x0, text.y).style).toMatchObject({ fg: 'green', bold: true });
  expect(buf.get(text.x1, text.y).style).toMatchObject({ fg: 'gray', dim: true });

  // 5 — percent: the readout after the bar takes its background from styles.percent.
  const pct = barOf("showPercent styles={{ percent: {color:'white',backgroundColor:'blue'} }}");
  const pctX = pct.line.indexOf('42%');
  expect(pctX).toBeGreaterThan(0);
  expect(buf.get(pctX, pct.y).style).toMatchObject({ fg: 'white', bg: 'blue' });

  // 6 — fill mode: no width, 76 cells (80 − border 2 − padding 2); the " 42%"
  // readout reserves its own 4 cells, so the bar has 72: 42% → 30 filled.
  const fill = barOf('no width → fills the row');
  expect(fill.line).toContain('█'.repeat(30) + '░'.repeat(42) + ' 42%');
  r.unmount();
});

test('the demo app renders and q quits', async () => {
  const backend = new TestBackend(80, 20);
  const r = await render(<App />, backend);
  await flushAsync(backend);
  expect(backend.lastFrame).toContain("styles={{ filled: 'cyan' }}");
  backend.press({ name: 'q' });
  await flushAsync(backend);
  await r.waitUntilExit();
});
