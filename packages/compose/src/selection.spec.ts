import { createElement, Fragment, type ReactNode } from 'react';
import { describe, expect, test } from 'vitest';
import { Box, Portal, Text, render, useInput } from '@flowtty/react';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';
import { createComposer } from './index.js';

// Selection rides the ordinary key path, which a backend only starts feeding
// once something subscribes to it — so every fixture keeps one subscriber (see
// packages/react/src/internal/selection.spec.tsx, and docs/input.md).
function Listening({ children }: { children?: ReactNode }): ReactNode {
  useInput(() => {});
  return createElement(Fragment, null, children);
}

function drag(backend: TestBackend, from: [number, number], to: [number, number]): void {
  backend.mouse('down', from[0], from[1]);
  backend.mouse('drag', to[0], to[1]);
  backend.mouse('up', to[0], to[1]);
}

describe('composed selection', () => {
  test('a drag started inside a scope copies only the scope', async () => {
    const outer = new TestBackend(24, 6);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 24, height: 6 } } });
    // A modal whose pixels come from the base tree: the log is portaled into
    // its own region, while the chrome around it is the base's.
    const modal = composer.overlay({
      opener: base,
      size: { kind: 'rect', rect: { left: 4, top: 1, width: 10, height: 3 } },
    });

    const root = await render(
      createElement(
        Listening,
        null,
        createElement(
          Box,
          { flexDirection: 'column' },
          createElement(Text, null, 'CHROME'),
          createElement(
            Portal,
            { target: modal },
            createElement(
              Box,
              { flexDirection: 'column', width: 10, height: 3, selectionScope: true },
              createElement(Text, null, 'log one'),
              createElement(Text, null, 'log two'),
            ),
          ),
        ),
      ),
      base,
      { selection: false },
    );

    try {
      await flushAsync(outer);
      // (4, 1) is the modal's first cell; the drag ends past its bottom-right
      // corner, so the scope's content rect is what bounds the copy.
      drag(outer, [4, 1], [13, 3]);
      await flush();
      expect(outer.clipboard).toEqual(['log one\nlog two']);
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  test('a drag started outside every scope copies the composed screen in visual order', async () => {
    const outer = new TestBackend(24, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 12, height: 4 } } });
    const right = composer.surface({ size: { kind: 'rect', rect: { left: 12, top: 0, width: 12, height: 4 } } });

    const leftRoot = await render(
      createElement(
        Listening,
        null,
        createElement(
          Box,
          { flexDirection: 'column' },
          createElement(Text, null, 'LEFT ONE'),
          createElement(Text, null, 'LEFT TWO'),
        ),
      ),
      left,
      { selection: false },
    );
    const rightRoot = await render(
      createElement(
        Box,
        { flexDirection: 'column' },
        createElement(Text, null, 'RIGHT ONE'),
        createElement(Text, null, 'RIGHT TWO'),
      ),
      right,
      { selection: false },
    );

    try {
      await flushAsync(outer);
      // Nothing on the screen is scoped: the drag reads the composed rows as
      // they look, left region then right region.
      drag(outer, [0, 0], [23, 1]);
      await flush();
      expect(outer.clipboard).toEqual(['LEFT ONE    RIGHT ONE\nLEFT TWO    RIGHT TWO']);
    } finally {
      rightRoot.unmount();
      leftRoot.unmount();
      composer.dispose();
    }
  });

  test("an overlay's painted cells are part of the copy", async () => {
    const outer = new TestBackend(20, 1);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 1 } } });
    // Opaque overlay over the middle of the base row: what a drag reads there
    // must be the overlay's cells, not the base's covered ones.
    const overlay = composer.overlay({
      opener: base,
      size: { kind: 'rect', rect: { left: 6, top: 0, width: 3, height: 1 } },
    });

    const baseRoot = await render(
      createElement(Listening, null, createElement(Text, null, 'LEFT      RIGHT')),
      base,
      { selection: false },
    );
    const overlayRoot = await render(createElement(Text, null, 'MID'), overlay, { selection: false });

    try {
      await flushAsync(outer);
      drag(outer, [0, 0], [19, 0]);
      await flush();
      expect(outer.clipboard).toEqual(['LEFT  MID RIGHT']);
    } finally {
      overlayRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  // The precedence rule the design carries across buffers: a region painted
  // before the scope is BEHIND it, so its opt-out must not cut a hole in what
  // the scope's surface paints over it.
  test('a region painted before a scope is behind it for the copy too', async () => {
    const outer = new TestBackend(20, 2);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 2 } } });
    const overlay = composer.overlay({
      opener: base,
      size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 1 } },
    });

    // The base's row is opted-out chrome, painted first.
    const baseRoot = await render(
      createElement(Listening, null, createElement(Box, { selectable: false }, createElement(Text, null, 'CHROME'))),
      base,
      { selection: false },
    );
    // A later scoped surface paints over the same row.
    const overlayRoot = await render(
      createElement(
        Box,
        { width: 20, height: 1, selectionScope: true },
        createElement(Text, null, 'SELECTED'),
      ),
      overlay,
      { selection: false },
    );

    try {
      await flushAsync(outer);
      drag(outer, [0, 0], [7, 0]);
      await flush();
      expect(outer.clipboard).toEqual(['SELECTED']);
    } finally {
      overlayRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  // The mirror of the rule above: an opaque region painted AFTER a scope
  // covers it for the copy too, so a press on that region is not confined by
  // the scope underneath it.
  test('an opaque region painted over a scope is not confined by it', async () => {
    const outer = new TestBackend(20, 1);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 1 } } });
    const overlay = composer.overlay({
      opener: base,
      size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 1 } },
    });

    // A narrow scope on the base row.
    const baseRoot = await render(
      createElement(
        Listening,
        null,
        createElement(Box, { width: 5, selectionScope: true }, createElement(Text, null, 'ABCDE')),
      ),
      base,
      { selection: false },
    );
    // An opaque, unscoped region over the whole row: what the person presses
    // is this, not the base pane's scope beneath it.
    const overlayRoot = await render(
      createElement(Text, null, '0123456789ABCDEFGHIJ'),
      overlay,
      { selection: false },
    );

    try {
      await flushAsync(outer);
      drag(outer, [0, 0], [19, 0]);
      await flush();
      expect(outer.clipboard).toEqual(['0123456789ABCDEFGHIJ']);
    } finally {
      overlayRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('a drag cannot leak out of a scope across a region edge', async () => {
    const outer = new TestBackend(24, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 12, height: 4 } } });
    const right = composer.surface({ size: { kind: 'rect', rect: { left: 12, top: 0, width: 12, height: 4 } } });

    const leftRoot = await render(
      createElement(
        Listening,
        null,
        createElement(
          Box,
          { width: 12, selectionScope: true },
          createElement(Text, null, 'LEFT'),
        ),
      ),
      left,
      { selection: false },
    );
    const rightRoot = await render(createElement(Text, null, 'RIGHT'), right, { selection: false });

    try {
      await flushAsync(outer);
      // The press is inside the left scope; the pointer crosses into the right
      // region, whose cells the scope's edge must keep out of the copy.
      drag(outer, [0, 0], [20, 0]);
      await flush();
      expect(outer.clipboard).toEqual(['LEFT']);
    } finally {
      rightRoot.unmount();
      leftRoot.unmount();
      composer.dispose();
    }
  });
});
