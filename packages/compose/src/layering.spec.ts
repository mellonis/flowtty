// Portal frames layer over the target root's frame instead of replacing it,
// and a click goes to the tree whose pixels are on top (the ownership rule the
// follow-up design chose: pixels decide).
import { createElement } from 'react';
import { expect, test } from 'vitest';
import { Buffer, type Backend, type Key } from '@flowtty/core';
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

test('a click over an overlay goes to the tree whose pixels are on top there', async () => {
  const outer = new TestBackend(30, 4);
  const composer = createComposer(outer);
  // The base tree opens the modal and fills it through a portal — so the
  // overlay's input target is the base tree while the overlay surface itself
  // owns the paint layers. A third tree's pixels land ON TOP of the modal's.
  const base = composer.surface({ size: rect(0, 30) });
  const deco = composer.surface({ size: rect(30, 4) });
  const modal = composer.overlay({ opener: base, size: rect(5, 8, 1, 2) });
  const clicks: string[] = [];

  const baseRoot = await render(
    createElement(Box, null,
      createElement(Text, { onClick: () => clicks.push('modal') }, 'BASE'),
      createElement(Portal, { target: modal }, createElement(Text, { onClick: () => clicks.push('modal') }, 'modal'))),
    base,
  );
  await flushAsync(outer);
  const decoRoot = await render(
    createElement(Portal, { target: modal }, createElement(Text, { onClick: () => clicks.push('deco') }, 'deco')),
    deco,
  );

  try {
    await flushAsync(outer);
    // (5, 1) is modal-local (0, 0): the deco tree's ink covers it (drawn
    // later), so the click is ITS input target's — never the base tree's,
    // whose modal pixel is underneath. (9, 1) is modal-local (4, 0): still
    // the modal content of the base tree, which reaches it as its own portal.
    outer.mouse('down', 5, 1);
    outer.mouse('up', 5, 1);
    await flush();
    outer.mouse('down', 9, 1);
    outer.mouse('up', 9, 1);
    await flush();
    expect(clicks).toEqual(['deco', 'modal']);
  } finally {
    decoRoot.unmount();
    baseRoot.unmount();
    composer.dispose();
  }
});

test('a portal layer under the overlay never hijacks a click over it', async () => {
  const outer = new TestBackend(30, 4);
  const composer = createComposer(outer);
  // A third tree paints ink into the BASE surface exactly where the modal
  // covers the screen — its pixels are hidden, and the click over them belongs
  // to the modal's content, not to the hidden layer.
  const base = composer.surface({ size: rect(0, 30) });
  const hidden = composer.surface({ size: rect(30, 4) });
  const modal = composer.overlay({ opener: base, size: rect(5, 8, 1, 2) });
  const clicks: string[] = [];

  const hiddenRoot = await render(
    createElement(Portal, { target: base },
      createElement(Box, { paddingLeft: 5, paddingTop: 1 },
        createElement(Text, { onClick: () => clicks.push('hidden') }, 'hid'))),
    hidden,
  );
  await flushAsync(outer);
  const baseRoot = await render(
    createElement(Box, null,
      createElement(Text, { onClick: () => clicks.push('modal') }, 'BASE'),
      createElement(Portal, { target: modal }, createElement(Text, { onClick: () => clicks.push('modal') }, 'modal'))),
    base,
  );

  try {
    await flushAsync(outer);
    // (5, 1) is where the hidden layer inked — and where the modal's pixel is.
    outer.mouse('down', 5, 1);
    outer.mouse('up', 5, 1);
    await flush();
    expect(clicks).toEqual(['modal']);
  } finally {
    baseRoot.unmount();
    hiddenRoot.unmount();
    composer.dispose();
  }
});

test("a self-portal tree: the visible base stays clickable; the bound's blanks are the portal's", async () => {
  const outer = new TestBackend(20, 4);
  const composer = createComposer(outer);
  // The DialogHost-migration shape: one tree paints the surface's base AND
  // portaled content of its own over it.
  const surface = composer.surface({ size: rect(0, 20) });
  const clicks: string[] = [];

  const root = await render(
    createElement(Box, { flexDirection: 'column' },
      createElement(Text, { onClick: () => clicks.push('base0') }, 'AAAAAAAA'),
      createElement(Text, { onClick: () => clicks.push('base1') }, 'BBBBBBBB'),
      createElement(Text, { onClick: () => clicks.push('base2') }, 'CCCCCCCC'),
      createElement(Portal, { target: surface },
        createElement(Box, { flexDirection: 'column' },
          createElement(Text, { onClick: () => clicks.push('portal') }, 'PPP'),
          createElement(Box, { height: 1 }),
          createElement(Text, { onClick: () => clicks.push('portal') }, 'QQQ')))),
    surface,
  );

  try {
    await flushAsync(outer);
    const rows = outer.lastFrame.split('\n');
    expect(rows[0]).toBe('PPPAAAAA');
    expect(rows[1]).toBe('   BBBBB');

    // (0, 0): the portal's ink — the portal's handler.
    outer.mouse('down', 0, 0);
    outer.mouse('up', 0, 0);
    await flush();
    // (1, 1): a blank INSIDE the portal's inked bound — the portal's own
    // blank row, nobody under it; the base pixel there is hidden.
    outer.mouse('down', 1, 1);
    outer.mouse('up', 1, 1);
    await flush();
    // (5, 1): outside the bound — the base IS the pixel there, and must be
    // clickable (the footprint is what was painted, cell by cell, never the
    // portal's whole layout extent).
    outer.mouse('down', 5, 1);
    outer.mouse('up', 5, 1);
    await flush();
    expect(clicks).toEqual(['portal', 'base1']);
  } finally {
    root.unmount();
    composer.dispose();
  }
});

test('a portal that unmounts takes its frame with it, and a re-portal stacks again', async () => {
  const outer = new TestBackend(12, 4);
  const composer = createComposer(outer);
  const target = composer.surface({ size: rect(0, 12) });
  const owner = composer.surface({ size: rect(20, 12) });

  const targetRoot = await render(
    createElement(Box, { flexDirection: 'column' },
      createElement(Text, null, 'AAAAAAAAAAAA'),
      createElement(Text, null, 'BBBBBBBBBBBB')),
    target,
  );
  const ownerRoot = await render(createElement(Portal, { target }, createElement(Text, null, 'WWWW')), owner);
  await flushAsync(outer);
  expect(outer.lastFrame.split('\n')[0]).toBe('WWWWAAAAAAAA');

  try {
    // The owner TREE unmounts: the portal's frame goes with it — the layer's
    // release comes from the portal's own teardown — and the base's row is
    // whole again.
    ownerRoot.unmount();
    await flushAsync(outer);
    expect(outer.lastFrame.split('\n')[0]).toBe('AAAAAAAAAAAA');

    // A portal again: the layer stacks over the base as before.
    await render(createElement(Portal, { target }, createElement(Text, null, 'ZZ')), owner);
    await flushAsync(outer);
    expect(outer.lastFrame.split('\n')[0]).toBe('ZZAAAAAAAAAA');
  } finally {
    targetRoot.unmount();
    composer.dispose();
  }
});

test('a released slot is dead for good: a late draw cannot resurrect its layer', async () => {
  const outer = new TestBackend(12, 2);
  const composer = createComposer(outer);
  const target = composer.surface({ size: rect(0, 12) });
  const stub: Backend = { size: () => ({ width: 12, height: 2 }), draw: () => {} };

  const targetRoot = await render(createElement(Text, null, 'AAAAAAAAAAAA'), target);
  const slot = target.attachLayer!(stub);
  const frame = (char: string): Buffer => {
    const buffer = new Buffer(12, 2);
    buffer.set(0, 0, char);
    return buffer;
  };

  try {
    await flushAsync(outer);
    slot.draw(frame('W'));
    await flushAsync(outer);
    expect(outer.lastFrame.split('\n')[0]).toBe('WAAAAAAAAAAA');

    slot.release();
    await flushAsync(outer);
    expect(outer.lastFrame.split('\n')[0]).toBe('AAAAAAAAAAAA');

    // The seam's own contract: a released slot holds no layer — the draw a
    // dying adapter might still have in flight is dropped, not composited.
    slot.draw(frame('Z'));
    await flushAsync(outer);
    expect(outer.lastFrame.split('\n')[0]).toBe('AAAAAAAAAAAA');
  } finally {
    slot.release();
    targetRoot.unmount();
    composer.dispose();
  }
});
