// Portal frames layer over the target root's frame instead of replacing it,
// and a click goes to the tree whose pixels are on top (the ownership rule the
// follow-up design chose: pixels decide).
import { createElement } from 'react';
import { expect, test } from 'vitest';
import type { Key } from '@flowtty/core';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';
import { Box, Portal, Text, render } from '@flowtty/react';
import { createComposer } from './index.js';

const rect = (left: number, width: number, top = 0, height = 4) =>
  ({ kind: 'rect' as const, rect: { left, top, width, height } });

test('portal ink paints over the target root frame; outside its bound the base shows', async () => {
  const outer = new TestBackend(12, 4);
  const composer = createComposer(outer);
  const target = composer.surface({ size: rect(0, 12) });
  const owner = composer.surface({ size: rect(20, 12) });

  const targetRoot = await render(
    createElement(Box, { flexDirection: 'column' },
      createElement(Text, null, 'AAAAAAAAAAAA'),
      createElement(Text, null, 'BBBBBBBBBBBB'),
    ),
    target,
  );
  const ownerRoot = await render(
    createElement(Portal, { target }, createElement(Text, null, 'WWWW')),
    owner,
  );

  try {
    await flushAsync(outer);
    const rows = outer.lastFrame.split('\n');
    // The portal's bound (4 cells of ink) replaces what is under it only.
    expect(rows[0]).toBe('WWWWAAAAAAAA');
    expect(rows[1]).toBe('BBBBBBBBBBBB');
  } finally {
    ownerRoot.unmount();
    targetRoot.unmount();
    composer.dispose();
  }
});

test('a second tree into the same target stacks; the later draw is on top', async () => {
  const outer = new TestBackend(12, 4);
  const composer = createComposer(outer);
  const target = composer.surface({ size: rect(0, 12) });
  const ownerA = composer.surface({ size: rect(20, 12) });
  const ownerB = composer.surface({ size: rect(40, 12) });

  const treeA = await render(
    createElement(Portal, { target }, createElement(Text, null, 'AAAA')),
    ownerA,
  );
  await flushAsync(outer);
  const treeB = await render(
    createElement(Portal, { target }, createElement(Text, null, 'BB')),
    ownerB,
  );

  try {
    await flushAsync(outer);
    const rows = outer.lastFrame.split('\n');
    // B drew after A: its two inked cells cover A's first two; A's ink stays
    // (AAAA is four cells: two remain visible right of B).
    expect(rows[0]).toBe('BBAA');
  } finally {
    treeB.unmount();
    treeA.unmount();
    composer.dispose();
  }
});

test('a click on portaled pixels reaches the owner tree, an uncovered cell the target root', async () => {
  const outer = new TestBackend(30, 4);
  const composer = createComposer(outer);
  // The target is placed at (20, 0); the owner sits at (0, 0) — a click on the
  // portal's pixels must travel across both roots' coordinates.
  const target = composer.surface({ size: rect(20, 8) });
  const owner = composer.surface({ size: rect(0, 8) });
  const clicks: string[] = [];

  const targetRoot = await render(
    createElement(Box, { flexDirection: 'column' },
      createElement(Text, null, '        '),
      createElement(Text, { onClick: (key: Key) => clicks.push(`base@${key.x},${key.y}`) }, 'BASEBASE'),
    ),
    target,
  );
  const ownerRoot = await render(
    createElement(Portal, { target },
      createElement(Text, { onClick: (key: Key) => clicks.push(`portal@${key.x},${key.y}`) }, 'PORTAL')),
    owner,
  );

  try {
    await flushAsync(outer);
    // (22, 0) is one of the portal's ink cells: the portal covers target-local
    // (2, 0); the base's row 1 cell below it is not covered by the portal.
    outer.mouse('down', 22, 0);
    outer.mouse('up', 22, 0);
    await flush();
    outer.mouse('down', 22, 1);
    outer.mouse('up', 22, 1);
    await flush();

    expect(clicks).toEqual(['portal@22,0', 'base@2,1']);
  } finally {
    ownerRoot.unmount();
    targetRoot.unmount();
    composer.dispose();
  }
});

test('over one cell the later-drawn portal owns the click; ownership is cell by cell', async () => {
  const outer = new TestBackend(30, 4);
  const composer = createComposer(outer);
  // The target owns screen columns 12–23; both owners' own regions sit aside
  // at (0, 0), so a delegated click's coordinates (screen minus the owner's
  // origin) are simply the screen's.
  const target = composer.surface({ size: rect(12, 12) });
  const ownerA = composer.surface({ size: rect(0, 8) });
  const ownerB = composer.surface({ size: rect(0, 8) });
  const clicks: string[] = [];
  const onClick = (label: string) => (key: Key) => clicks.push(`${label}@${key.x},${key.y}`);

  const targetRoot = await render(
    createElement(Text, { onClick: onClick('base') }, 'BBBBBBBBBBBB'),
    target,
  );
  const treeA = await render(
    createElement(Portal, { target }, createElement(Text, { onClick: onClick('A') }, 'AAAA')),
    ownerA,
  );
  await flushAsync(outer);
  const treeB = await render(
    createElement(Portal, { target }, createElement(Text, { onClick: onClick('B') }, 'BB')),
    ownerB,
  );

  try {
    await flushAsync(outer);
    // (12, 0) is target-local (0, 0): the tie cell both portals ink — the
    // later draw (B) owns it, tie-breaking by draw order only. (14, 0) is
    // local (2, 0): B stops at two cells, so A's own ink owns it. (18, 0) is
    // local (6, 0): no portal inks it, so it is the base root's.
    for (const [x, y] of [[12, 0], [14, 0], [18, 0]]) {
      outer.mouse('down', x, y);
      outer.mouse('up', x, y);
      await flush();
    }
    expect(clicks).toEqual(['B@12,0', 'A@14,0', 'base@6,0']);
  } finally {
    treeB.unmount();
    treeA.unmount();
    targetRoot.unmount();
    composer.dispose();
  }
});
