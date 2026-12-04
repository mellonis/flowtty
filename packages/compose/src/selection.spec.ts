import { createElement, Fragment, type ReactNode } from 'react';
import { describe, expect, test } from 'vitest';
import { Box, Portal, Text, render, useInput } from '@flowtty/react';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';
import { createComposer, type ComposerCopyEvent } from './index.js';
import type { SurfaceKey } from './routing.js';

// Selection rides the ordinary key path, which a backend only starts feeding
// once something subscribes to it — so every fixture keeps one subscriber (see
// packages/react/src/internal/selection.spec.tsx, and docs/input.md).
function Listening({ children }: { children?: ReactNode }): ReactNode {
  useInput(() => {});
  return createElement(Fragment, null, children);
}

// A claiming overlay's root: records what it hears, backdrop events included.
function ClaimProbe({ seen }: { seen: { name: string; backdrop: boolean | undefined }[] }): ReactNode {
  useInput((key) => {
    seen.push({ name: key.name, backdrop: (key as SurfaceKey).backdrop });
  });
  return createElement(Text, null, 'MODAL');
}

function drag(backend: TestBackend, from: [number, number], to: [number, number]): void {
  backend.mouse('down', from[0], from[1]);
  backend.mouse('drag', to[0], to[1]);
  backend.mouse('up', to[0], to[1]);
}

// Every cell of the last frame that came back inverse — the composer's
// selection highlight is the only thing that may put one there.
function inverseCells(backend: TestBackend): string[] {
  const buffer = backend.lastBuffer;
  if (buffer === null) return [];
  const out: string[] = [];
  for (let y = 0; y < buffer.height; y++) {
    for (let x = 0; x < buffer.width; x++) if (buffer.get(x, y).style.inverse) out.push(`${x},${y}`);
  }
  return out;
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

  // Clause (a) of the precedence rule: a drag inside a scope loses exactly the
  // opted-out regions painted OVER that scope (here chrome on a later surface)
  // and keeps the scope's un-occluded cells.
  test("an opaque region painted over a scope opts out of the scope's copy", async () => {
    const outer = new TestBackend(20, 3);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 3 } } });
    const chrome = composer.overlay({
      opener: base,
      size: { kind: 'rect', rect: { left: 5, top: 1, width: 10, height: 1 } },
    });

    const baseRoot = await render(
      createElement(
        Listening,
        null,
        createElement(
          Box,
          { flexDirection: 'column', width: 20, height: 3, selectionScope: true },
          createElement(Text, null, 'AAAAAAAAAAAAAAAAAAAA'),
          createElement(Text, null, 'BBBBBBBBBBBBBBBBBBBB'),
          createElement(Text, null, 'CCCCCCCCCCCCCCCCCCCC'),
        ),
      ),
      base,
      { selection: false },
    );
    // Chrome painted after the scope, opted out of selection, covering the
    // middle of the scope's second row.
    const chromeRoot = await render(
      createElement(
        Box,
        { selectable: false, width: 10, height: 1 },
        createElement(Text, null, 'SECRET'),
      ),
      chrome,
      { selection: false },
    );

    try {
      await flushAsync(outer);
      drag(outer, [0, 0], [19, 2]);
      await flush();
      expect(outer.clipboard).toEqual([
        'AAAAAAAAAAAAAAAAAAAA\nBBBBBBBBBB\nCCCCCCCCCCCCCCCCCCCC',
      ]);
      expect(outer.clipboard[0]).not.toContain('SECRET');
    } finally {
      chromeRoot.unmount();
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

  // A composed copy is an event of the composer, not of any one root: one
  // finished gesture, one event, whether or not the terminal accepted the text.
  test('a finished drag reports one onCopy event with its text', async () => {
    const events: ComposerCopyEvent[] = [];
    const outer = new TestBackend(20, 1);
    const composer = createComposer(outer, { onCopy: (event) => events.push(event) });
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 1 } } });

    const root = await render(
      createElement(Listening, null, createElement(Text, null, 'COPY ME')),
      base,
      { selection: false },
    );

    try {
      await flushAsync(outer);
      drag(outer, [0, 0], [6, 0]);
      await flush();
      expect(events).toEqual([{ text: 'COPY ME', delivered: true, source: 'selection' }]);
      expect(outer.clipboard).toEqual(['COPY ME']);
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  // The pbcopy fallback: the event still fires when the terminal has no OSC 52,
  // so the app can deliver the text itself.
  test('onCopy fires with delivered false when the terminal has no clipboard', async () => {
    const events: ComposerCopyEvent[] = [];
    const outer = new TestBackend(20, 1);
    outer.clipboardAvailable = false;
    const composer = createComposer(outer, { onCopy: (event) => events.push(event) });
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 1 } } });

    const root = await render(
      createElement(Listening, null, createElement(Text, null, 'COPY ME')),
      base,
      { selection: false },
    );

    try {
      await flushAsync(outer);
      drag(outer, [0, 0], [6, 0]);
      await flush();
      expect(outer.clipboard).toEqual([]);
      expect(events).toEqual([{ text: 'COPY ME', delivered: false, source: 'selection' }]);
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  // The composer's onCopy runs on the key path, exactly where a single-root
  // onCopy does. An app callback that throws (a pbcopy spawn with ENOENT) must
  // not escape the mouseup: the event goes through onError as `'callback'` and
  // the key still reaches the surface that owns the pointer.
  test('a throwing onCopy is reported and the mouseup still reaches the surface', async () => {
    const seen: string[] = [];
    const errors: { error: unknown; source: string }[] = [];
    const outer = new TestBackend(20, 1);
    const composer = createComposer(outer, {
      onCopy: () => { throw new Error('pbcopy: ENOENT'); },
      onError: (info) => { errors.push(info); },
    });
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 1 } } });

    function KeyEcho(): ReactNode {
      useInput((key) => { seen.push(key.name); });
      return createElement(Text, null, 'COPY ME');
    }

    const root = await render(createElement(KeyEcho), base, { selection: false });

    try {
      await flushAsync(outer);
      expect(() => drag(outer, [0, 0], [6, 0])).not.toThrow();
      await flush();
      expect(errors).toHaveLength(1);
      expect(errors[0]!.source).toBe('callback');
      expect(seen).toEqual(['mousedown', 'mousedrag', 'mouseup']);
      // The text went to the terminal before the app's callback was told about it.
      expect(outer.clipboard).toEqual(['COPY ME']);
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  // A claim makes everything outside its own regions a backdrop event, and that
  // floor holds on the selection axis too: the modality promise is not bypassed
  // by a drag that would otherwise select the inert screen beneath.
  test('a claim makes the selection axis inert outside its regions', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 10, height: 4 } } });
    const right = composer.surface({ size: { kind: 'rect', rect: { left: 10, top: 0, width: 10, height: 4 } } });

    const leftRoot = await render(
      createElement(Listening, null, createElement(Text, null, 'LEFT')),
      left,
      { selection: false },
    );
    const rightRoot = await render(createElement(Text, null, 'RIGHT'), right, { selection: false });
    const modal = composer.overlay({
      opener: left,
      claim: true,
      size: { kind: 'rect', rect: { left: 5, top: 1, width: 10, height: 2 } },
    });
    const seen: { name: string; backdrop: boolean | undefined }[] = [];
    const modalRoot = await render(createElement(ClaimProbe, { seen }), modal, { selection: false });

    try {
      await flushAsync(outer);
      // Row 0 is outside the claim: inert. The same press is the claim's
      // backdrop event, but it must not start a selection of what is beneath.
      drag(outer, [0, 0], [19, 0]);
      await flush();
      expect(outer.clipboard).toEqual([]);
      expect(inverseCells(outer)).toEqual([]);
      expect(seen).toEqual([
        { name: 'mousedown', backdrop: true },
        { name: 'mousedrag', backdrop: true },
        { name: 'mouseup', backdrop: true },
      ]);

      // With the claim gone the same gesture is the composed-screen copy again.
      modal.close();
      await flushAsync(outer);
      drag(outer, [0, 0], [19, 0]);
      await flush();
      expect(outer.clipboard).toEqual(['LEFT      RIGHT']);
    } finally {
      modalRoot.unmount();
      rightRoot.unmount();
      leftRoot.unmount();
      composer.dispose();
    }
  });

  test("a claim's own region keeps the copy inside it (the guard's complement)", async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 4 } } });
    const baseRoot = await render(
      createElement(Listening, null, createElement(Text, null, 'BASE')),
      base,
      { selection: false },
    );
    const modal = composer.overlay({
      opener: base,
      claim: true,
      size: { kind: 'rect', rect: { left: 5, top: 1, width: 10, height: 2 } },
    });
    const seen: { name: string; backdrop: boolean | undefined }[] = [];
    const modalRoot = await render(createElement(ClaimProbe, { seen }), modal, { selection: false });

    try {
      await flushAsync(outer);
      // The other half of the guard: a drag INSIDE the claim's own region is an
      // ordinary selection of its own pixels — live axis (the cells highlight),
      // real copy, and the keys are region events, not backdrop ones.
      drag(outer, [5, 1], [9, 1]);
      await flush();
      expect(outer.clipboard).toEqual(['MODAL']);
      expect(seen).toEqual([
        { name: 'mousedown', backdrop: undefined },
        { name: 'mousedrag', backdrop: undefined },
        { name: 'mouseup', backdrop: undefined },
      ]);
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });
});
