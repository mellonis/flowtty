import React, { useState } from 'react';
import { describe, expect, test } from 'vitest';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import { render } from '../internal/render.js';
import { Box } from './base/Box.js';
import { Text } from './base/Text.js';
import { Canvas } from './Canvas.js';

describe('Canvas', () => {
  test('draws into its content rect, cell by cell, with the size in hand', async () => {
    const backend = new TestBackend(10, 3);
    const seen: number[][] = [];
    const r = await render(
      <Canvas width={10} height={3} border="single" draw={(s) => {
        seen.push([s.width, s.height]);
        s.set(0, 0, '#');
        s.text(2, 0, 'hi');
        s.fill(0, 0, 1, 1, '─');   // overwrites the '#' — later writes win
      }} />,
      backend,
    );
    await flushAsync(backend);
    const rows = backend.lastFrame.split('\n');
    expect(rows[1]).toBe('│─ hi    │');
    expect(rows[2]).toBe('└────────┘');   // the hook drew only inside the content rect
    expect(seen[seen.length - 1]).toEqual([8, 1]);   // width−2, height−2
    r.unmount();
  });

  test('styles layer over the box ink and ground; the box border and background stay the box’s', async () => {
    const backend = new TestBackend(6, 1);
    const r = await render(
      <Canvas width={6} height={1} color="green" backgroundColor="black"
        draw={(s) => { s.set(0, 0, 'a'); s.set(1, 0, 'b', { color: 'red' }); }} />,
      backend,
    );
    await flushAsync(backend);
    const buf = backend.lastBuffer!;
    expect(buf.get(0, 0).style).toMatchObject({ fg: 'green', bg: 'black' });
    expect(buf.get(1, 0).style).toMatchObject({ fg: 'red', bg: 'black' });
    r.unmount();
  });

  test('the hook sees the box text painted before it and the children painted after it', async () => {
    const backend = new TestBackend(6, 1);
    const r = await render(
      <Canvas width={6} height={1} draw={(s) => { s.set(2, 0, '|'); s.set(3, 0, 'x'); }}>
        <Box position="absolute" left={3} top={0} width={1} height={1}><Text>Z</Text></Box>
      </Canvas>,
      backend,
    );
    await flushAsync(backend);
    expect(backend.lastFrame.split('\n')[0]).toBe('  |Z');
    r.unmount();
  });

  test('the surface reads back what is already there (a layer over content)', async () => {
    const backend = new TestBackend(8, 1);
    const r = await render(
      <Canvas width={8} height={1} draw={(s) => {
        // Paint the cells the box's own text left: every 'a' becomes 'A'.
        for (let x = 0; x < s.width; x++) {
          if (s.get(x, 0).char === 'a') s.set(x, 0, 'A');
        }
      }}>aa ha</Canvas>,
      backend,
    );
    await flushAsync(backend);
    expect(backend.lastFrame.split('\n')[0]).toBe('AA hA');
    r.unmount();
  });

  test('a redraw follows a re-render: the hook runs on every paint with the fresh props', async () => {
    const backend = new TestBackend(6, 1);
    let bump!: () => void;
    function Step() {
      const [n, setN] = useState(1);
      bump = () => setN(2);
      return <Canvas width={6} height={1} draw={(s) => { s.set(0, 0, String(n)); }} />;
    }
    const r = await render(<Step />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame.split('\n')[0]).toBe('1');
    bump();
    await flushAsync(backend);
    expect(backend.lastFrame.split('\n')[0]).toBe('2');
    r.unmount();
  });
});
