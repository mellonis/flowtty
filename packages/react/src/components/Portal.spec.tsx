import React from 'react';
import { useState } from 'react';
import { expect, test } from 'vitest';
import type { Buffer, Key } from '@flowtty/core';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';
import { takeApplyCounts, type PortalTarget } from '@flowtty/core/host';
import { render, type FrameStats } from '../internal/render.js';
import { Box } from './base/Box.js';
import { Text } from './base/Text.js';
import { useInput } from '../hooks/useInput.js';
import { Portal } from './Portal.js';

// A test-surface PortalTarget: a size to lay out against, a place to collect
// the frames painted into it, and an origin for pointer mapping. The shape a
// composing layer's region already has.
class SurfaceTarget implements PortalTarget {
  frames: Buffer[] = [];
  constructor(
    private readonly w: number,
    private readonly h: number,
    private readonly at: { x: number; y: number } = { x: 0, y: 0 },
  ) {}
  size(): { width: number; height: number } {
    return { width: this.w, height: this.h };
  }
  draw(buffer: Buffer): void {
    this.frames.push(buffer);
  }
  origin(): { x: number; y: number } {
    return this.at;
  }
}

test('portal children paint into the target and not into the opener\'s frame', async () => {
  const backend = new TestBackend(20, 4);
  const target = new SurfaceTarget(12, 3);
  const r = await render(
    <Box flexDirection="column">
      <Text>OPENER</Text>
      <Portal target={target}>
        <Text>MODAL</Text>
      </Portal>
    </Box>,
    backend,
  );
  await flushAsync(backend);
  // The opener's frame carries no trace of the portaled children ...
  expect(backend.lastFrame).toContain('OPENER');
  expect(backend.lastFrame).not.toContain('MODAL');
  // ... and the target collected a frame of its own, at the target's size,
  // painted with exactly those children.
  const into = target.frames[target.frames.length - 1]!;
  expect(into.width).toBe(12);
  expect(into.height).toBe(3);
  expect(into.toString()).toContain('MODAL');
  expect(into.toString()).not.toContain('OPENER');
  r.unmount();
});

test('a Portal without a target renders in place', async () => {
  // The same tree twice — no Portal at all, and its children inside a Portal
  // with no target. Identical bytes and identical frame costs is the
  // additivity pin: the fallback is the one code path a single-root app runs.
  const tree = (
    <Box flexDirection="column">
      <Text>row 1</Text>
      <Text>row 2</Text>
    </Box>
  );
  const run = async (element: React.ReactNode): Promise<{ frame: string; stat: FrameStats }> => {
    const backend = new TestBackend(20, 4);
    const stats: FrameStats[] = [];
    takeApplyCounts();
    const r = await render(element, backend, { onFrame: (stat) => { stats.push(stat); } });
    await flushAsync(backend);
    const out = { frame: backend.lastFrame, stat: stats[0]! };
    r.unmount();
    return out;
  };
  const bare = await run(tree);
  const wrapped = await run(<Portal>{tree}</Portal>);
  expect(wrapped.frame).toBe(bare.frame);
  expect(wrapped.stat.applied).toBe(bare.stat.applied);
  expect(wrapped.stat.skipped).toBe(bare.stat.skipped);
});

test("the opener's state drives its portaled modal", async () => {
  const backend = new TestBackend(20, 4);
  const target = new SurfaceTarget(14, 2);
  function App() {
    const [count, setCount] = useState(0);
    useInput((key: Key) => {
      if (key.name === 'u') setCount((c) => c + 1);
    });
    return (
      <Box flexDirection="column">
        <Text>base</Text>
        <Portal target={target}>
          <Text>{`count: ${count}`}</Text>
        </Portal>
      </Box>
    );
  }
  const r = await render(<App />, backend);
  await flushAsync(backend);
  expect(target.frames[target.frames.length - 1]!.toString()).toContain('count: 0');
  backend.press({ name: 'u' });
  await flush();
  // State, handlers and context stay in the opener's tree — only the pixels
  // moved, and the counter's new value lands in the target's frame.
  expect(target.frames[target.frames.length - 1]!.toString()).toContain('count: 1');
  expect(backend.lastFrame).not.toContain('count:');
  r.unmount();
});

test("a click inside portaled content reaches the opener tree's onClick", async () => {
  const backend = new TestBackend(20, 6);
  // The target sits at (5, 3) on the screen: the click is delivered in the
  // opener's coordinates and mapped through the target's origin.
  const target = new SurfaceTarget(10, 3, { x: 5, y: 3 });
  const clicks: string[] = [];
  const seen: string[] = [];
  function App() {
    useInput((key: Key) => { seen.push(key.name); });
    return (
      <Box flexDirection="column">
        <Text onClick={() => clicks.push('base')}>BASE</Text>
        <Portal target={target}>
          <Text onClick={(key: Key) => clicks.push(`modal@${key.x},${key.y}`)}>MODAL</Text>
        </Portal>
      </Box>
    );
  }
  const r = await render(<App />, backend);
  await flushAsync(backend);
  // (5, 3) is the portaled box's (0, 0) through the target's origin.
  backend.mouse('down', 5, 3);
  backend.mouse('up', 5, 3);
  await flush();
  expect(clicks).toEqual(['modal@5,3']);
  // The same key stream with ordinary frame coordinates reaches the opener's
  // own content — the portal does not steal cells outside its footprint.
  backend.mouse('down', 1, 0);
  backend.mouse('up', 1, 0);
  await flush();
  expect(clicks).toEqual(['modal@5,3', 'base']);
  expect(seen).toEqual([]);
  r.unmount();
});
