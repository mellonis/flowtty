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

test('a blank cell inside a portal footprint never clicks the hidden content beneath', async () => {
  const backend = new TestBackend(20, 4);
  // The target covers frame rows 2-3 (x 0-12). Its content is ONE row tall
  // (a fixed-height line), so row 1 of the portal container is a blank the
  // portal layer paints and owns — and the opener's own clickable box sits at
  // that very frame cell, hidden under the portal's blank.
  const target = new SurfaceTarget(12, 2, { x: 0, y: 2 });
  const clicks: string[] = [];
  const seen: string[] = [];
  function App() {
    useInput((key: Key) => { seen.push(key.name); });
    return (
      <Box flexDirection="column" onClick={() => clicks.push('under')}>
        <Text>row 0</Text>
        <Text>row 1</Text>
        <Text>row 2</Text>
        <Text>UNDER</Text>
        <Portal target={target}>
          <Box height={1} onClick={(key: Key) => clicks.push(`modal@${key.x},${key.y}`)}>
            <Text>MODAL</Text>
          </Box>
        </Portal>
      </Box>
    );
  }
  const r = await render(<App />, backend);
  await flushAsync(backend);

  // The portal's own row still clicks.
  backend.mouse('down', 2, 2);
  backend.mouse('up', 2, 2);
  await flush();
  expect(clicks).toEqual(['modal@2,2']);

  // (2, 3) is inside the target's footprint (x 0-12, rows 2-3) but on its
  // BLANK row: the portal layer owns the cell the way paint does — the frame
  // box beneath is hidden content and is never clicked. The keys go on to
  // useInput as ordinary input, since no box claimed them.
  backend.mouse('down', 2, 3);
  backend.mouse('up', 2, 3);
  await flush();
  expect(clicks).toEqual(['modal@2,2']);
  expect(seen).toEqual(['mousedown', 'mouseup']);

  // Outside the footprint the frame is live again — the portal steals no
  // cells beyond what it paints.
  backend.mouse('down', 15, 3);
  backend.mouse('up', 15, 3);
  await flush();
  expect(clicks).toEqual(['modal@2,2', 'under']);
  r.unmount();
});

test("a portal's unmount leaves the registry balanced", async () => {
  const backend = new TestBackend(20, 4);
  const target = new SurfaceTarget(12, 2);
  function App() {
    const [show, setShow] = useState(true);
    const [tick, setTick] = useState(0);
    useInput((key: Key) => {
      if (key.name === 't') setShow((s) => !s);
      if (key.name === 'r') setTick((n) => n + 1);
    });
    return (
      <Box flexDirection="column">
        <Text>{`tick: ${tick}`}</Text>
        {show ? <Portal target={target}><Text>MODAL</Text></Portal> : null}
      </Box>
    );
  }
  const r = await render(<App />, backend);
  await flushAsync(backend);
  expect(target.frames.length).toBeGreaterThan(0);
  expect(target.frames[0]!.toString()).toContain('MODAL');
  const framesAtMount = target.frames.length;

  // Hide the portal and repaint: the frame changes, the target must not be
  // repainted — a leaked registration would keep painting an empty frame
  // into the live target on every later commit (wiping the surface).
  backend.press({ name: 't' });
  backend.press({ name: 'r' });
  await flush();
  expect(backend.frames.length).toBeGreaterThan(1);
  expect(target.frames).toHaveLength(framesAtMount);

  // Mount/unmount cycles are balanced both ways: show it again and the target
  // paints once more.
  backend.press({ name: 't' });
  await flush();
  expect(target.frames.length).toBeGreaterThan(framesAtMount);
  const framesAtRemount = target.frames.length;

  backend.press({ name: 't' });
  backend.press({ name: 'r' });
  await flush();
  expect(target.frames).toHaveLength(framesAtRemount);
  backend.press({ name: 't' });
  await flush();
  expect(target.frames.length).toBeGreaterThan(framesAtRemount);
  const framesAtLast = target.frames.length;

  // And after the last teardown the count is frozen through any repaints.
  backend.press({ name: 't' });
  backend.press({ name: 'r' });
  await flush();
  backend.press({ name: 'r' });
  await flush();
  expect(target.frames).toHaveLength(framesAtLast);
  r.unmount();
});

test("two portals of one tree into one target are one root: both land, neither replaces the other", async () => {
  const backend = new TestBackend(20, 4);
  const target = new SurfaceTarget(12, 3);
  const r = await render(
    <Box>
      <Portal target={target}>
        <Text>AAAA</Text>
      </Portal>
      <Portal target={target}>
        <Box paddingTop={2}>
          <Text>BBBB</Text>
        </Box>
      </Portal>
    </Box>,
    backend,
  );
  await flushAsync(backend);
  // One container per target: the two subtrees share ONE portal root and both
  // land in its frame — a second `<Portal>` names the same root, so it can
  // never replace the first one's content (the layer identity a composing
  // target keeps is per tree × target).
  const rows = target.frames[target.frames.length - 1]!.toString().split('\n');
  expect(rows[0]).toContain('AAAA');
  expect(rows[2]).toContain('BBBB');
  r.unmount();
});
