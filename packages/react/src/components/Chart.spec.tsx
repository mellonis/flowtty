import React from 'react';
import { describe, expect, test } from 'vitest';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import { render } from '../internal/render.js';
import { Chart } from './Chart.js';

const DATA = [0, 0.5, 1, 0.66, 0.33, 0, 0.5, 1, 0.5, 0];

describe('Chart', () => {
  test('draws a braille plot: the curve is connected — no column along it is blank', async () => {
    const backend = new TestBackend(58, 14);
    const r = await render(
      <Chart width={52} height={10} border="round" series={[{ data: DATA, color: 'cyan' }]} />,
      backend,
    );
    await flushAsync(backend);
    const buf = backend.lastBuffer!;
    // Every plot column (all 50 inside the border) carries at least one braille
    // glyph — a dots-only plot leaves holes on steep slopes.
    for (let x = 1; x <= 50; x++) {
      let any = false;
      for (let y = 1; y <= 8; y++) {
        const ch = buf.get(x, y).char;
        const cp = ch.codePointAt(0)!;
        if (cp >= 0x2800 && cp <= 0x28ff && ch !== '⠀') { any = true; break; }
      }
      expect(any, `column ${x} has a braille dot`).toBe(true);
    }
    // Every braille glyph in the plot carries the series colour.
    let coloured = 0;
    for (let y = 0; y < buf.height; y++) for (let x = 0; x < buf.width; x++) {
      const cell = buf.get(x, y);
      const cp = cell.char.codePointAt(0)!;
      if (cp >= 0x2800 && cp <= 0x28ff && cell.char !== '⠀') {
        expect(cell.style.fg, `cell ${x},${y}`).toBe('cyan');
        coloured += 1;
      }
    }
    expect(coloured).toBeGreaterThan(15);
    r.unmount();
  });

  test('yLabel adds the axis and tick labels; xLabels add the └ row', async () => {
    const backend = new TestBackend(58, 14);
    const r = await render(
      <Chart width={52} height={10} border="round" series={[{ data: DATA }]}
        yLabel={(v) => v.toFixed(1)} xLabels={['t0', 't1', 't2']} />,
      backend,
    );
    await flushAsync(backend);
    const rows = backend.lastFrame.split('\n');
    // The y axis is a │ column, the tick labels sit left of it.
    expect(rows[1]).toContain('1.0│');
    expect(rows[7]).toContain('0.0│');
    // The x row starts with └ at the axis column and carries the labels.
    const xRow = rows[8]!;
    expect(xRow).toContain('└');
    expect(xRow).toContain('t0');
    expect(xRow).toContain('t1');
    expect(xRow).toContain('t2');
    r.unmount();
  });

  test('without yLabel/xLabels the plot fills the whole box — no axis, no tick row', async () => {
    const backend = new TestBackend(30, 6);
    const r = await render(
      <Chart width={20} height={4} series={[{ data: DATA }]} />,
      backend,
    );
    await flushAsync(backend);
    const frame = backend.lastFrame.split('\n').slice(0, 4).join('\n');
    expect(frame).not.toContain('│');
    expect(frame).not.toContain('└');
    r.unmount();
  });

  test('braille={false} draws one dot per cell instead of a dot grid', async () => {
    const backend = new TestBackend(30, 8);
    const r = await render(
      <Chart width={20} height={4} braille={false} series={[{ data: [0, 1, 0, 1, 0] }]} />,
      backend,
    );
    await flushAsync(backend);
    const frame = backend.lastFrame;
    expect(frame).toContain('•');
    expect(frame).not.toMatch(/[\u2800-\u28ff]/);
    r.unmount();
  });

  test('a single sample lands mid-plot; an empty series draws nothing', async () => {
    const a = new TestBackend(20, 4);
    const r1 = await render(<Chart width={10} height={4} series={[{ data: [5] }]} />, a);
    await flushAsync(a);
    expect(a.lastFrame).toMatch(/[\u2800-\u28ff]/);
    r1.unmount();

    const b = new TestBackend(20, 4);
    const r2 = await render(<Chart width={10} height={4} series={[{ data: [] }]} />, b);
    await flushAsync(b);
    expect(b.lastFrame.trim()).toBe('');
    r2.unmount();
  });
});
