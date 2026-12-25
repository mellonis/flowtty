import React from 'react';
import { describe, test, expect } from 'vitest';
import { render } from '../internal/render.js';
import { ProgressBar } from './ProgressBar.js';
import { Box } from './base/Box.js';
import { Text } from './base/Text.js';
import { TestBackend, flushAsync } from '@flowtty/core/testing';

describe('ProgressBar', () => {
  test('fills the fixed width proportionally to the fraction', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(<ProgressBar value={0.5} width={10} />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame.trim()).toBe('█████░░░░░');
    r.unmount();
  });

  test('derives the fraction from value/total', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(<ProgressBar value={3} total={4} width={8} />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame.trim()).toBe('██████░░'); // round(0.75*8)=6
    r.unmount();
  });

  test('clamps out-of-range values', async () => {
    const over = new TestBackend(20, 1);
    const ro = await render(<ProgressBar value={5} total={4} width={6} />, over);
    await flushAsync(over);
    expect(over.lastFrame.trim()).toBe('██████');
    ro.unmount();

    const under = new TestBackend(20, 1);
    const ru = await render(<ProgressBar value={-1} width={6} />, under);
    await flushAsync(under);
    expect(under.lastFrame.trim()).toBe('░░░░░░');
    ru.unmount();
  });

  test('appends a percent readout when showPercent is set', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(<ProgressBar value={0.42} width={10} showPercent />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('42%');
    r.unmount();
  });

  // Characterization: this passed before the styles change too — kept so the
  // fill-mode geometry stays pinned.
  test('fill mode + showPercent: the readout reserves its own space', async () => {
    const backend = new TestBackend(10, 1);
    const r = await render(<ProgressBar value={1} showPercent />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame.trim()).toBe('█████ 100%');
    r.unmount();
  });

  test('fills the row when no width is given (onLayout-measured)', async () => {
    const backend = new TestBackend(10, 1);
    const r = await render(<ProgressBar value={1} />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame.trim()).toBe('██████████');
    r.unmount();
  });

  test('fill mode keeps its row on the first (unmeasured) frame', async () => {
    const backend = new TestBackend(10, 2);
    const r = await render(
      <Box flexDirection="column">
        <ProgressBar value={0.5} />
        <Text>below</Text>
      </Box>,
      backend,
    );
    await flushAsync(backend);
    // No showPercent: the bar holds its row on EVERY painted frame — the first
    // one is the pre-measure frame (width 0), so "below" stays on row 1.
    expect(backend.frames.length).toBeGreaterThan(0);
    for (const frame of backend.frames) {
      expect(frame.split('\n')[1]!.trim()).toBe('below');
    }
    r.unmount();
  });

  test('default styles: empty cells are dim in the surrounding ink, the rest carry no colour', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(<ProgressBar value={0.5} width={4} />, backend);
    await flushAsync(backend);
    const buf = backend.lastBuffer!;
    expect(buf.get(0, 0).style).toEqual({});
    expect(buf.get(3, 0).style).toEqual({ dim: true });
    r.unmount();
  });

  test('styles colours each role: filled, empty, percent', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(
      <ProgressBar value={0.5} width={10} showPercent
        styles={{ filled: 'cyan', empty: 'gray', percent: 'magenta' }} />,
      backend,
    );
    await flushAsync(backend);
    const buf = backend.lastBuffer!;
    expect(buf.get(0, 0).style).toMatchObject({ fg: 'cyan' });                // filled
    expect(buf.get(8, 0).style).toMatchObject({ fg: 'gray', dim: true });     // empty keeps its dim
    expect(buf.get(10, 0).style.fg).toBe('magenta');                          // ' ' before 50%
    expect(buf.get(11, 0).style.fg).toBe('magenta');                          // '5' of the percent
    r.unmount();
  });

  test('a role style is a whole TextStyle: bold, background, and dim: false on the empty cells', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(
      <ProgressBar value={0.5} width={4} showPercent
        styles={{ filled: { bold: true, backgroundColor: 'blue' }, empty: { dim: false, color: 'red' }, percent: { underline: true } }} />,
      backend,
    );
    await flushAsync(backend);
    const buf = backend.lastBuffer!;
    expect(buf.get(0, 0).style).toMatchObject({ bold: true, bg: 'blue' });
    expect(buf.get(3, 0).style).toMatchObject({ fg: 'red' });
    expect(buf.get(3, 0).style.dim).toBeFalsy();          // dim: false turns the default dim off
    expect(buf.get(6, 0).style.underline).toBe(true);      // ' 50%' starts at col 5 — col 6 is its '5'
    r.unmount();
  });

  test('styles.empty with a bare colour keeps the empty cells dim', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(<ProgressBar value={0.5} width={4} styles={{ empty: '#777777' }} />, backend);
    await flushAsync(backend);
    expect(backend.lastBuffer!.get(3, 0).style).toMatchObject({ fg: '#777777', dim: true });
    r.unmount();
  });

  test('styles on the percent readout: background, and the readout keeps its leading space', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(
      <ProgressBar value={0.5} width={10} showPercent styles={{ percent: { color: 'black', backgroundColor: 'green' } }} />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame.trim()).toBe('█████░░░░░ 50%');
    expect(backend.lastBuffer!.get(11, 0).style).toMatchObject({ fg: 'black', bg: 'green' });
    r.unmount();
  });

  test('without styles no cell carries a colour — only the empty cells are dim', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(<ProgressBar value={0.5} width={10} showPercent />, backend);
    await flushAsync(backend);
    const buf = backend.lastBuffer!;
    for (let x = 0; x < 13; x++) {
      const st = buf.get(x, 0).style;
      expect(st.fg, `cell ${x}`).toBeUndefined();
      expect(st.bg, `cell ${x}`).toBeUndefined();
      expect(st.dim === true, `cell ${x} dim`).toBe(x >= 5 && x < 10);
    }
    r.unmount();
  });
});
