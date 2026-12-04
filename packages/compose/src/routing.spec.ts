import { createElement } from 'react';
import { describe, expect, test } from 'vitest';
import { Box, Text, Portal, render, useInput } from '@flowtty/react';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';
import type { Key } from '@flowtty/core';
import { createComposer } from './index.js';
import type { SurfaceKey } from './routing.js';

// A region's root: painted text plus a key ledger. `consume` makes it a
// keyboard owner (a modal that swallows everything) — no tree is ever told it
// is inert; delivery alone decides that.
function Probe({ label, seen, consume }: { label: string; seen: Key[]; consume?: (key: Key) => boolean }) {
  useInput((key) => {
    seen.push(key);
    return consume?.(key);
  });
  return createElement(Box, null, createElement(Text, null, label));
}

const full = { kind: 'rect' as const, rect: { left: 0, top: 0, width: 20, height: 4 } };
const names = (keys: readonly Key[]): (string | undefined)[] => keys.map((key) => key.name);
const backdrop = (key: Key): boolean | undefined => (key as SurfaceKey).backdrop;

describe('input routing', () => {
  test('a click goes to the topmost region under the cursor, in local coordinates', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const lower = composer.surface({ size: full });
    const upper = composer.surface({ size: { kind: 'rect', rect: { left: 5, top: 1, width: 10, height: 2 } } });
    const lowerKeys: Key[] = [];
    const upperKeys: Key[] = [];

    const lowerRoot = await render(createElement(Probe, { label: 'LOWER', seen: lowerKeys }), lower);
    const upperRoot = await render(createElement(Probe, { label: 'UPPER', seen: upperKeys }), upper);

    try {
      await flushAsync(outer);
      // (7, 2) is inside both regions; the upper one paints last, so it wins.
      outer.mouse('down', 7, 2);
      await flush();

      expect(upperKeys.map((key) => [key.name, key.x, key.y])).toEqual([['mousedown', 2, 1]]);
      expect(lowerKeys).toEqual([]);
    } finally {
      upperRoot.unmount();
      lowerRoot.unmount();
      composer.dispose();
    }
  });

  test('a click on the scrim reaches the claiming overlay as a backdrop event', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    // A claimed modal at (5, 1) — the rest of the screen is its scrim.
    const overlay = composer.overlay({
      opener: base,
      claim: true,
      size: { kind: 'rect', rect: { left: 5, top: 1, width: 10, height: 2 } },
    });
    const modalKeys: Key[] = [];
    const modalRoot = await render(createElement(Probe, { label: 'MODAL', seen: modalKeys }), overlay);

    try {
      await flushAsync(outer);
      // (2, 3) is over the base surface, which the claim makes inert: the event
      // goes to the claiming entry as a backdrop, mapped into ITS region.
      outer.mouse('down', 2, 3);
      await flush();

      expect(modalKeys.map((key) => ({ name: key.name, x: key.x, y: key.y, backdrop: backdrop(key) })))
        .toEqual([{ name: 'mousedown', x: -3, y: 2, backdrop: true }]);
      expect(baseKeys).toEqual([]);

      // Inside the claim's own region the same click carries no backdrop flag.
      outer.mouse('down', 6, 2);
      await flush();
      expect([modalKeys[1]!.x, modalKeys[1]!.y]).toEqual([1, 1]);
      expect(backdrop(modalKeys[1]!)).toBeUndefined();
      expect(baseKeys).toEqual([]);
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('a wheel over an inert region is dropped', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    const overlay = composer.overlay({
      opener: base,
      claim: true,
      size: { kind: 'rect', rect: { left: 0, top: 0, width: 5, height: 1 } },
    });
    const modalKeys: Key[] = [];
    const modalRoot = await render(createElement(Probe, { label: 'MODAL', seen: modalKeys }), overlay);

    try {
      await flushAsync(outer);
      // Modality makes everything below deaf, wheels included: the wheel on the
      // inert base is dropped, not rerouted as a backdrop the way a click is.
      expect(outer.press({ name: 'wheeldown', x: 10, y: 3, count: 2 })).toBe(false);
      await flush();
      expect(baseKeys).toEqual([]);
      expect(modalKeys).toEqual([]);

      // The same wheel inside the claim still lands — the drop is inertness,
      // not wheels in general.
      outer.wheel('down', 1, 0, 2);
      await flush();
      expect(modalKeys.map((key) => [key.name, key.count])).toEqual([['wheeldown', 2]]);
      expect(baseKeys).toEqual([]);
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test("a wheel at one region's edge never reaches the neighbour", async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 10, height: 4 } } });
    const right = composer.surface({ size: { kind: 'rect', rect: { left: 10, top: 0, width: 10, height: 4 } } });
    const leftKeys: Key[] = [];
    const rightKeys: Key[] = [];

    const leftRoot = await render(createElement(Probe, { label: 'LEFT', seen: leftKeys }), left);
    const rightRoot = await render(createElement(Probe, { label: 'RIGHT', seen: rightKeys }), right);

    try {
      await flushAsync(outer);
      // Column 9 is the left region's last cell: one gesture, one surface, and
      // its coalesced count is not split across the boundary.
      outer.wheel('down', 9, 0, 3);
      await flush();
      expect(leftKeys.map((key) => [key.name, key.x, key.y, key.count])).toEqual([['wheeldown', 9, 0, 3]]);
      expect(rightKeys).toEqual([]);

      // Column 10 opens the right region; the left hears nothing more.
      outer.wheel('up', 10, 0);
      await flush();
      expect(rightKeys.map((key) => [key.name, key.x, key.y, key.count])).toEqual([['wheelup', 0, 0, 1]]);
      expect(leftKeys).toHaveLength(1);
    } finally {
      rightRoot.unmount();
      leftRoot.unmount();
      composer.dispose();
    }
  });

  test('an unconsumed key returns falsy to outer.onKey', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);

    try {
      await flushAsync(outer);
      expect(outer.press({ name: 'x' })).toBe(false);
      expect(names(baseKeys)).toEqual(['x']);
    } finally {
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('a consumed key returns true', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    // A claiming modal that swallows every key: the composer must relay that
    // consumption to the outer backend as a strict `true`.
    const overlay = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
    const modalKeys: Key[] = [];
    const modalRoot = await render(
      createElement(Probe, { label: 'MODAL', seen: modalKeys, consume: () => true }),
      overlay,
    );

    try {
      await flushAsync(outer);
      expect(outer.press({ name: 'a' })).toBe(true);
      expect(names(modalKeys)).toEqual(['a']);
      expect(baseKeys).toEqual([]);
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('a typed key pressed twice does not break the glass', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    const overlay = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
    const modalKeys: Key[] = [];
    const modalRoot = await render(
      createElement(Probe, { label: 'MODAL', seen: modalKeys, consume: () => true }),
      overlay,
    );

    try {
      await flushAsync(outer);
      // The break-glass chord's shape is a control chord (docs/input.md): a
      // modal that consumes typing must not lose its claim to a fast typist.
      expect(outer.press({ name: 'a' })).toBe(true);
      expect(outer.press({ name: 'a' })).toBe(true);
      expect(outer.press({ name: 'b' })).toBe(true);
      expect(names(modalKeys)).toEqual(['a', 'a', 'b']);
      expect(baseKeys).toEqual([]);
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('a consumed key between two chords resets the break-glass window', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    const overlay = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
    const modalKeys: Key[] = [];
    const modalRoot = await render(
      createElement(Probe, { label: 'MODAL', seen: modalKeys, consume: () => true }),
      overlay,
    );

    try {
      await flushAsync(outer);
      // Arm, then a consumed typed key on the way to the second chord. The
      // window is one uninterrupted pair: the typing clears it, so the next
      // Ctrl+C arms again instead of releasing.
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      expect(outer.press({ name: 'a' })).toBe(true);
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      // Still claiming: the fourth press is the release itself, delivered and
      // consumed. Without the reset the THIRD would have released, and this
      // fourth would have reached the base instead (false).
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      // Three chords reached the modal: the arming press, then the pair.
      expect(modalKeys.filter((key) => key.ctrl && key.name === 'c')).toHaveLength(3);
      expect(baseKeys).toEqual([]);

      // Now the pair has released: the next chord falls through.
      expect(outer.press({ name: 'c', ctrl: true })).toBe(false);
      expect(baseKeys.map((key) => [key.name, key.ctrl])).toContainEqual(['c', true]);
      expect(modalKeys).toHaveLength(4);
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('the break-glass chord releases the claim and swallows the chord, the next Ctrl+C falls through', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    // The trap: a surface that consumes everything, terminal chords included.
    const overlay = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
    const modalKeys: Key[] = [];
    const modalRoot = await render(
      createElement(Probe, { label: 'MODAL', seen: modalKeys, consume: () => true }),
      overlay,
    );

    try {
      await flushAsync(outer);
      // The claim consumes the chord; pressing it again inside the window
      // releases the claim instead of letting the terminal be trapped.
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      expect(modalKeys.filter((key) => key.ctrl && key.name === 'c')).toHaveLength(2);

      // Nothing closed: the modal is still painted, but the base is live again
      // and nobody consumes the next Ctrl+C — it falls through to the outer
      // default (falsy), which is what would exit.
      expect(outer.lastFrame.split('\n')[0]!.startsWith('MODAL')).toBe(true);
      expect(outer.press({ name: 'c', ctrl: true })).toBe(false);
      expect(baseKeys.map((key) => [key.name, key.ctrl])).toContainEqual(['c', true]);
      expect(modalKeys).toHaveLength(2);

      // Release means everything below stops being inert, not only the chord.
      outer.press({ name: 'q' });
      expect(names(baseKeys)).toContain('q');
      expect(modalKeys).toHaveLength(2);
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('the break-glass chord also unfocuses a trapping overlay, so the next Ctrl+C falls through', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    // The hostage scene: a consume-all modal that ALSO holds focus. Releasing
    // its claim is only half the escape if every later key still lands on it.
    const overlay = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
    const modalKeys: Key[] = [];
    const modalRoot = await render(
      createElement(Probe, { label: 'MODAL', seen: modalKeys, consume: () => true }),
      overlay,
    );

    try {
      await flushAsync(outer);
      composer.focus(overlay);
      expect(composer.focused).toBe(overlay);

      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);

      // Focus reveals what the claim covered: it sits on the topmost entry
      // below the released one, not on the modal that was trapping the keys.
      expect(composer.focused).toBe(base);
      // Nothing closed — the modal is still painted ...
      expect(outer.lastFrame.split('\n')[0]!.startsWith('MODAL')).toBe(true);

      // ... but the chord now reaches a handler that does not consume it, so
      // the outer default (exit) would fire.
      expect(outer.press({ name: 'c', ctrl: true })).toBe(false);
      expect(baseKeys.map((key) => [key.name, key.ctrl])).toContainEqual(['c', true]);
      expect(modalKeys).toHaveLength(2);
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test("the break-glass reveal follows the revealed entry's input target", async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    // A portaled overlay: no root of its own, so its keys belong to the base
    // tree. It sits directly below the trap in the stack.
    const portaled = composer.overlay({ opener: base, size: { kind: 'fit' } });
    const trap = composer.overlay({ opener: portaled, claim: true, size: { kind: 'fit' } });
    const trapKeys: Key[] = [];
    const trapRoot = await render(
      createElement(Probe, { label: 'TRAP', seen: trapKeys, consume: () => true }),
      trap,
    );

    try {
      await flushAsync(outer);
      composer.focus(trap);
      expect(composer.focused).toBe(trap);

      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);

      // The revealed entry is the portaled one; focus must land on the tree
      // that owns its content (the base), never on a surface no key reaches.
      expect(composer.focused).toBe(base);
    } finally {
      trapRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  // The portal seam end to end: the modal's pixels come from the OPENER's
  // tree (`<Portal>`), so the overlay entry owns no root and its input target
  // is the opener's surface — routing agrees with where the content lives.
  test('a click on a portaled modal reaches the opener tree, coordinates mapped through the surface origin', async () => {
    const outer = new TestBackend(20, 6);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 6 } } });
    // No root is ever mounted on this surface: the base's own tree paints it.
    const modal = composer.overlay({
      opener: base,
      size: { kind: 'rect', rect: { left: 5, top: 2, width: 10, height: 3 } },
    });
    const clicks: string[] = [];
    const seen: string[] = [];
    function App() {
      useInput((key: Key) => { seen.push(key.name); });
      return createElement(
        Box,
        null,
        createElement(Text, { onClick: () => clicks.push('base') }, 'BASE'),
        createElement(
          Portal,
          { target: modal },
          createElement(Text, { onClick: (key: Key) => clicks.push(`modal@${key.x},${key.y}`) }, 'MODAL'),
        ),
      );
    }
    const root = await render(createElement(App), base);

    try {
      await flushAsync(outer);
      // Screen (6, 3) is inside the modal's region (and modal-local (1, 1)):
      // the pointer follows the topmost region to the modal's ENTRY, the
      // entry's input target is the opener's surface, and the opener's mouse
      // walk maps the cell through the surface origin onto the portaled box.
      outer.mouse('down', 6, 3);
      outer.mouse('up', 6, 3);
      await flush();
      expect(clicks).toEqual(['modal@6,3']);

      // Outside the portal footprint the same key stream reaches the opener's
      // own content — the portaled subtree does not steal its base's cells.
      outer.mouse('down', 1, 0);
      outer.mouse('up', 1, 0);
      await flush();
      expect(clicks).toEqual(['modal@6,3', 'base']);
      expect(seen).toEqual([]);
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  test("a backdrop click under a portaled claim reaches the opener's input, not its boxes", async () => {
    const outer = new TestBackend(20, 6);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 6 } } });
    const modal = composer.overlay({
      opener: base,
      claim: true,
      size: { kind: 'rect', rect: { left: 5, top: 2, width: 10, height: 3 } },
    });
    const clicks: string[] = [];
    const seen: [string, boolean | undefined][] = [];
    function App() {
      useInput((key: Key) => { seen.push([key.name, backdrop(key)]); });
      return createElement(
        Box,
        null,
        createElement(Text, { onClick: () => clicks.push('base') }, 'BASE'),
        createElement(
          Portal,
          { target: modal },
          createElement(Text, { onClick: () => clicks.push('modal') }, 'MODAL'),
        ),
      );
    }
    const root = await render(createElement(App), base);

    try {
      await flushAsync(outer);
      // (1, 0) is outside the claiming modal — its backdrop territory. It is
      // the claiming tree's event to interpret (dismiss, ignore), and nothing
      // below the claim is ever clicked: the positions the backdrop carries
      // are not a hit-test against the base's content.
      outer.mouse('down', 1, 0);
      outer.mouse('up', 1, 0);
      await flush();
      expect(clicks).toEqual([]);
      expect(seen).toEqual([['mousedown', true], ['mouseup', true]]);
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  test('a non-render onResize subscriber does not flip inputTarget', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    const overlay = composer.overlay({
      opener: base,
      claim: true,
      size: { kind: 'rect', rect: { left: 5, top: 1, width: 10, height: 2 } },
    });
    // App code watches resizes on the overlay surface — that is NOT a render
    // root attached to it. Only a real renderer attach overrides ownership;
    // the overlay's content stays with the tree that opened it, so the claim's
    // keys follow the opener chain.
    overlay.onResize?.(() => {});

    try {
      await flushAsync(outer);
      expect(outer.press({ name: 'k' })).toBe(false);
      expect(names(baseKeys)).toEqual(['k']);
    } finally {
      baseRoot.unmount();
      composer.dispose();
    }
  });
});

describe('the hit set is the paint set', () => {
  test('a click reaches only the surfaces that have painted', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const lower = composer.surface({ size: full });
    const lowerSeen: Key[] = [];
    const lowerRoot = await render(createElement(Probe, { label: 'LOWER', seen: lowerSeen }), lower);
    await flushAsync(outer);

    // A latecomer painting the same cells — but not yet painted at the click:
    // there is nothing there, so the click below is live (painted pixels only).
    const upper = composer.surface({ size: full });
    outer.mouse('down', 2, 1);
    outer.mouse('up', 2, 1);
    await flush();
    expect(lowerSeen.map((key) => key.name)).toEqual(['mousedown', 'mouseup']);

    const upperSeen: Key[] = [];
    const upperRoot = await render(createElement(Probe, { label: 'UPPER', seen: upperSeen }), upper);
    await flushAsync(outer);
    outer.mouse('down', 2, 1);
    outer.mouse('up', 2, 1);
    await flush();
    // Now the upper paints it: the click belongs to it alone.
    expect(lowerSeen.map((key) => key.name)).toEqual(['mousedown', 'mouseup']);
    expect(upperSeen.map((key) => key.name)).toEqual(['mousedown', 'mouseup']);

    upperRoot.unmount();
    lowerRoot.unmount();
    composer.dispose();
  });

  test('a click below a fit region that settled under its cap reaches nobody', async () => {
    const outer = new TestBackend(20, 6);
    const composer = createComposer(outer);
    const seen: Key[] = [];
    const fit = composer.surface({ size: { kind: 'fit', maxWidth: 20, maxHeight: 2 } });
    const root = await render(
      createElement(Box, { flexDirection: 'column' },
        createElement(Probe, { label: 'row-0', seen }),
        createElement(Text, null, 'row-1'),
        createElement(Text, null, 'row-2'),
        createElement(Text, null, 'row-3'),
      ),
      fit,
    );
    await flushAsync(outer);
    // A fit surface reports content-sized height (`Infinity`, the unbounded
    // convention); its region settles under the cap. Rows below the cap are
    // nobody's — what is painted is what is clickable.

    outer.mouse('down', 1, 3); // below the capped footprint
    outer.mouse('up', 1, 3);
    await flush();
    expect(seen).toEqual([]);

    root.unmount();
    composer.dispose();
  });
});

describe('hover ownership', () => {
  const billed = (label: string, events: string[]) => ({
    onClick: () => {},
    onHoverChange: (hovered: boolean) => events.push(`${label}:${hovered}`),
  });

  test('a claim clears the hover the pointer held on the tree it makes inert', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const events: string[] = [];
    const root = await render(
      createElement(Box, null, createElement(Text, billed('base', events), 'BASE')),
      base,
    );

    try {
      await flushAsync(outer);
      outer.mouse('move', 1, 0);
      await flush();
      expect(events).toEqual(['base:true']);

      // The pointer rests on the base tree's box when a modal of its own tree
      // opens above it and claims the keyboard. The base tree is inert now and
      // hears no keys — the leave the pointer owes it can never arrive later.
      // The claim activation pays it now.
      const modal = composer.overlay({ opener: base, claim: true, size: { kind: 'rect', rect: { left: 5, top: 1, width: 8, height: 2 } } });
      const modalRoot = await render(createElement(Text, null, 'MODAL'), modal);
      await flushAsync(outer);
      expect(events).toEqual(['base:true', 'base:false']);
      modalRoot.unmount();
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  test('the pointer leaving a tree for another hands its hover off', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 10, height: 4 } } });
    const right = composer.surface({ size: { kind: 'rect', rect: { left: 10, top: 0, width: 10, height: 4 } } });
    const events: string[] = [];
    const leftRoot = await render(
      createElement(Box, null, createElement(Text, billed('left', events), 'LEFT')),
      left,
    );
    const rightRoot = await render(
      createElement(Box, null, createElement(Text, billed('right', events), 'RIGHT')),
      right,
    );

    try {
      await flushAsync(outer);
      outer.mouse('move', 2, 0);
      await flush();
      outer.mouse('move', 12, 0);
      await flush();

      // The hover moves with the pointer: `left` is told it was left before
      // `right` is told it was entered — one hover owner at a time, as in a
      // browser where the pointer crosses from one element to another.
      expect(events).toEqual(['left:true', 'left:false', 'right:true']);
    } finally {
      rightRoot.unmount();
      leftRoot.unmount();
      composer.dispose();
    }
  });
});

describe('the break-glass chord, hardened', () => {
  test('breakGlass: false leaves every chord to the claim', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer, { breakGlass: false });
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];
    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    const overlay = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
    const modalKeys: Key[] = [];
    const modalRoot = await render(
      createElement(Probe, { label: 'MODAL', seen: modalKeys, consume: () => true }),
      overlay,
    );

    try {
      await flushAsync(outer);
      // No escape hatch: the option turns the chord pairing off entirely, so
      // the ninth press is the claim's exactly like the first.
      for (let i = 0; i < 9; i++) expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      expect(modalKeys.filter((key) => key.ctrl && key.name === 'c')).toHaveLength(9);
      expect(baseKeys).toEqual([]);
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('a chord pair outside the window does not release the claim', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer, { breakGlassMs: 5 });
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];
    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    const overlay = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
    const modalKeys: Key[] = [];
    const modalRoot = await render(
      createElement(Probe, { label: 'MODAL', seen: modalKeys, consume: () => true }),
      overlay,
    );

    try {
      await flushAsync(outer);
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      // The window is one short pair: let it expire before the second press.
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      // Still claimed: the pair timed out, so each press only armed again —
      // an unconsumed key is still impossible below the claim.
      outer.press({ name: 'q' });
      expect(baseKeys).toEqual([]);
      expect(names(modalKeys)).toEqual(['c', 'c', 'q']);
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('releasing the claim is not closing the overlay', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const baseKeys: Key[] = [];
    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    const overlay = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
    const modalKeys: Key[] = [];
    const modalRoot = await render(
      createElement(Probe, { label: 'MODAL', seen: modalKeys, consume: () => true }),
      overlay,
    );

    try {
      await flushAsync(outer);
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      expect(outer.press({ name: 'c', ctrl: true })).toBe(true);
      // The release stops the claim and that is ALL it does: the entry stays
      // on the stack, painted — closing is a separate act of the owner.
      expect(outer.lastFrame.split('\n')[0]!.startsWith('MODAL')).toBe(true);
      overlay.close();
      await flushAsync(outer);
      expect(outer.lastFrame).not.toContain('MODAL');
    } finally {
      modalRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });
});

describe('hover ownership, drag edition', () => {
  test('a drag crossing into another tree does not move the hover; the next move does', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 10, height: 4 } } });
    const right = composer.surface({ size: { kind: 'rect', rect: { left: 10, top: 0, width: 10, height: 4 } } });
    const events: string[] = [];
    const billed = (label: string) => ({
      onClick: () => {},
      onHoverChange: (hovered: boolean) => events.push(`${label}:${hovered}`),
    });
    const leftRoot = await render(createElement(Box, null, createElement(Text, billed('left'), 'LEFT')), left);
    const rightRoot = await render(createElement(Box, null, createElement(Text, billed('right'), 'RIGHT')), right);

    try {
      await flushAsync(outer);
      outer.mouse('move', 2, 0);
      await flush();
      // A drag does NOT move the hover — the single-tree rule
      // (core/host/mouse.spec) held across the split: the drag events reach
      // `right`, but the hover stays on `left` until the pointer actually
      // moves there.
      outer.mouse('down', 9, 0);
      outer.mouse('drag', 12, 0);
      outer.mouse('up', 12, 0);
      await flush();
      expect(events).toEqual(['left:true']);

      // The move is what hands it off.
      outer.mouse('move', 12, 0);
      await flush();
      expect(events).toEqual(['left:true', 'left:false', 'right:true']);
    } finally {
      rightRoot.unmount();
      leftRoot.unmount();
      composer.dispose();
    }
  });
});
