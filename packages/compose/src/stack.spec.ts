import { createElement } from 'react';
import { describe, expect, test } from 'vitest';
import { Box, Text, render, useInput } from '@flowtty/react';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';
import { createComposer } from './index.js';

// A region's root: painted text plus a key ledger. Delivery is the only
// mechanism under test — the tree is never told it is inert.
function Probe({ label, seen }: { label: string; seen: string[] }) {
  useInput((key) => { seen.push(key.name); });
  return createElement(Box, null, createElement(Text, null, label));
}

// The same root without a key subscriber: a surface that claims the keyboard
// still has nowhere to put a key, and nothing below it may hear one.
function Quiet({ label }: { label: string }) {
  return createElement(Box, null, createElement(Text, null, label));
}

describe('overlay stack', () => {
  test('a later overlay enters just above its opener', async () => {
    const outer = new TestBackend(40, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 4 } } });
    const right = composer.surface({ size: { kind: 'rect', rect: { left: 20, top: 0, width: 20, height: 4 } } });

    const leftRoot = await render(createElement(Quiet, { label: 'LEFT' }), left);
    const rightRoot = await render(createElement(Quiet, { label: 'RIGHT' }), right);
    let overlayRoot: { unmount(): void } | undefined;

    try {
      await flushAsync(outer);
      expect(outer.lastFrame.split('\n')[0]).toBe('LEFT                RIGHT');

      // Opened from the left base region; the overlay's own (rect) region spans
      // the screen, so it is painted over BOTH base regions — its entry sits
      // above the whole base band, not just above its opener's row.
      const overlay = composer.overlay({
        opener: left,
        size: { kind: 'rect', rect: { left: 0, top: 0, width: 40, height: 4 } },
      });
      overlayRoot = await render(createElement(Quiet, { label: 'OVERLAY' }), overlay);
      await flushAsync(outer);

      // The overlay's opaque frame covers the right base region too; a stacking
      // bug that inserted it between the two base surfaces would leave 'RIGHT'.
      expect(outer.lastFrame).toBe('OVERLAY');
      expect(outer.lastBuffer!.get(20, 0).char).toBe(' ');
    } finally {
      overlayRoot?.unmount();
      leftRoot.unmount();
      rightRoot.unmount();
      composer.dispose();
    }
  });

  test('a child overlay stacks over its parent while a foreign claim stays on top', async () => {
    const outer = new TestBackend(40, 4);
    const composer = createComposer(outer);
    const hostBase = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 4 } } });
    const pluginBase = composer.surface({ size: { kind: 'rect', rect: { left: 20, top: 0, width: 20, height: 4 } } });
    const hostKeys: string[] = [];
    const pluginKeys: string[] = [];
    const childKeys: string[] = [];

    const hostBaseRoot = await render(createElement(Quiet, { label: 'HB' }), hostBase);
    const pluginBaseRoot = await render(createElement(Quiet, { label: 'PB' }), pluginBase);
    let hostRoot: { unmount(): void } | undefined;
    let pluginRoot: { unmount(): void } | undefined;
    let childRoot: { unmount(): void } | undefined;

    try {
      await flushAsync(outer);

      // The host prompt opens first and claims the keyboard.
      const host = composer.overlay({ opener: hostBase, claim: true, size: { kind: 'fit' } });
      hostRoot = await render(createElement(Probe, { label: 'HOST', seen: hostKeys }), host);
      await flushAsync(outer);

      // A plugin overlay opened later from a base region enters directly above
      // the base band — below the earlier host claim, never over it. It claims
      // too: a later claim from a foreign opener must not displace the earlier
      // one (the binding rule is order, not "who asked last").
      const plugin = composer.overlay({ opener: pluginBase, claim: true, size: { kind: 'fit' } });
      pluginRoot = await render(createElement(Probe, { label: 'PLUGIN', seen: pluginKeys }), plugin);
      await flushAsync(outer);

      // Both overlays sit at (0, 0): the host's content covers the plugin's
      // first four cells, so 'HOSTIN' is the host painted over the plugin.
      expect(outer.lastFrame.split('\n')[0]!.startsWith('HOSTIN')).toBe(true);

      outer.press({ name: 'x' });
      await flush();
      // The host holds the claim; the plugin below it is inert by delivery.
      expect(hostKeys).toEqual(['x']);
      expect(pluginKeys).toEqual([]);

      // Opened from inside the host's own entry: this one goes above the host.
      const child = composer.overlay({ opener: host, claim: true, size: { kind: 'fit' } });
      childRoot = await render(createElement(Probe, { label: 'CHILD', seen: childKeys }), child);
      await flushAsync(outer);

      expect(outer.lastFrame.split('\n')[0]!.startsWith('CHILD')).toBe(true);

      outer.press({ name: 'y' });
      await flush();
      expect(childKeys).toEqual(['y']);
      // The host is now below the claim too; the plugin stays deaf.
      expect(hostKeys).toEqual(['x']);
      expect(pluginKeys).toEqual([]);
    } finally {
      childRoot?.unmount();
      pluginRoot?.unmount();
      hostRoot?.unmount();
      hostBaseRoot.unmount();
      pluginBaseRoot.unmount();
      composer.dispose();
    }
  });

  test('closing an overlay reveals the entry below', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 4 } } });
    const baseKeys: string[] = [];
    const hostKeys: string[] = [];
    const childKeys: string[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    let hostRoot: { unmount(): void } | undefined;
    let childRoot: { unmount(): void } | undefined;

    try {
      await flushAsync(outer);
      expect(outer.lastFrame.split('\n')[0]).toBe('BASE');

      const host = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
      hostRoot = await render(createElement(Probe, { label: 'HOST', seen: hostKeys }), host);
      await flushAsync(outer);
      expect(outer.lastFrame.split('\n')[0]!.startsWith('HOST')).toBe(true);

      outer.press({ name: 'a' });
      await flush();
      expect(hostKeys).toEqual(['a']);
      expect(baseKeys).toEqual([]);

      const child = composer.overlay({ opener: host, claim: true, size: { kind: 'fit' } });
      childRoot = await render(createElement(Probe, { label: 'CHILD', seen: childKeys }), child);
      await flushAsync(outer);
      expect(outer.lastFrame.split('\n')[0]!.startsWith('CHILD')).toBe(true);

      outer.press({ name: 'b' });
      await flush();
      expect(childKeys).toEqual(['b']);
      expect(hostKeys).toEqual(['a']);

      // Closing the child reveals the host beneath it and hands the claim back:
      // the host hears the next key, the base still hears nothing.
      child.close();
      await flushAsync(outer);
      expect(outer.lastFrame.split('\n')[0]!.startsWith('HOST')).toBe(true);

      outer.press({ name: 'c' });
      await flush();
      expect(hostKeys).toEqual(['a', 'c']);
      expect(baseKeys).toEqual([]);
      expect(childKeys).toEqual(['b']);

      // With the last claimed overlay gone, the base is revealed and live again.
      host.close();
      await flushAsync(outer);
      expect(outer.lastFrame.split('\n')[0]).toBe('BASE');

      outer.press({ name: 'd' });
      await flush();
      expect(baseKeys).toEqual(['d']);
    } finally {
      childRoot?.unmount();
      hostRoot?.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('regions below a claim receive no keys and no pointer events', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 4 } } });
    const baseKeys: string[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    let overlayRoot: { unmount(): void } | undefined;

    try {
      await flushAsync(outer);
      outer.press({ name: 'a' });
      await flush();
      expect(baseKeys).toEqual(['a']);

      // A claimed overlay with no input subscriber of its own: keys are withheld
      // from everything below the claim even though the claim has nowhere to
      // put them.
      const overlay = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
      overlayRoot = await render(createElement(Quiet, { label: 'HOST' }), overlay);
      await flushAsync(outer);

      outer.press({ name: 'b' });
      await flush();
      expect(baseKeys).toEqual(['a']);

      // The other half of this test's name: a pointer over the inert base is
      // not delivered to it either. The claim hears it as a backdrop (and has
      // no handler), so the region below sees no pointer event at all.
      outer.mouse('down', 10, 3);
      await flush();
      expect(baseKeys).toEqual(['a']);

      // After close() the base is live again — no tree flag was ever touched.
      overlay.close();
      await flushAsync(outer);
      outer.press({ name: 'c' });
      await flush();
      expect(baseKeys).toEqual(['a', 'c']);

      // ...pointer events included: the same click now reaches the base root.
      outer.mouse('down', 5, 0);
      await flush();
      expect(baseKeys).toEqual(['a', 'c', 'mousedown']);
    } finally {
      overlayRoot?.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('a scrim overlay dims the regions below without erasing them', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 4 } } });

    const baseRoot = await render(
      createElement(Box, null, createElement(Text, { color: 'green', bold: true }, 'abcdefghijklmnopqrst')),
      base,
    );
    let overlayRoot: { unmount(): void } | undefined;

    try {
      await flushAsync(outer);
      expect(outer.lastBuffer!.get(4, 0)).toEqual({ char: 'e', style: { fg: 'green', bold: true } });

      // The scrim is its own dim-only layer under the content layer: the content
      // buffer is opaque, so a full-screen scrim cannot be a property of it.
      const overlay = composer.overlay({ opener: base, scrim: true, size: { kind: 'fit' } });
      overlayRoot = await render(createElement(Quiet, { label: 'M' }), overlay);
      await flushAsync(outer);

      // The modal's own cell is content, not dimmed.
      expect(outer.lastBuffer!.get(0, 0)).toEqual({ char: 'M', style: {} });
      // Cells outside the modal keep their glyphs and lose only `bold` — the
      // one dim rule `Box backdrop="dim"` uses.
      expect(outer.lastBuffer!.get(4, 0)).toEqual({ char: 'e', style: { fg: 'green', dim: true } });
      expect(outer.lastBuffer!.get(10, 0)).toEqual({ char: 'k', style: { fg: 'green', dim: true } });
    } finally {
      overlayRoot?.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  // T4's LIFO consequence, pinned so later tasks do not assume later-wins
  // between siblings: both overlays enter at the same slot above their opener,
  // so the one opened FIRST keeps the top (the host-prompt-vs-plugin rule).
  test('two overlays opened from one opener stack newest below oldest', async () => {
    const outer = new TestBackend(20, 2);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 2 } } });

    const baseRoot = await render(createElement(Quiet, { label: 'BASE' }), base);
    let firstRoot: { unmount(): void } | undefined;
    let secondRoot: { unmount(): void } | undefined;

    try {
      await flushAsync(outer);
      // Both fit regions settle at (0, 0), same size, so the paint order is
      // the only thing that can decide which label the cell shows.
      const first = composer.overlay({ opener: base, size: { kind: 'fit' } });
      firstRoot = await render(createElement(Quiet, { label: 'OLD' }), first);
      await flushAsync(outer);
      const second = composer.overlay({ opener: base, size: { kind: 'fit' } });
      secondRoot = await render(createElement(Quiet, { label: 'NEW' }), second);
      await flushAsync(outer);

      expect(outer.lastFrame.split('\n')[0]!.startsWith('OLD')).toBe(true);
      expect([0, 1, 2].map((x) => outer.lastBuffer!.get(x, 0).char).join('')).toBe('OLD');
    } finally {
      secondRoot?.unmount();
      firstRoot?.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('closing an overlay twice is idempotent', async () => {
    const outer = new TestBackend(20, 2);
    const composer = createComposer(outer);
    const base = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 20, height: 2 } } });
    const baseKeys: string[] = [];

    const baseRoot = await render(createElement(Probe, { label: 'BASE', seen: baseKeys }), base);
    const overlay = composer.overlay({ opener: base, claim: true, size: { kind: 'fit' } });
    const overlayKeys: string[] = [];
    const overlayRoot = await render(createElement(Probe, { label: 'HOST', seen: overlayKeys }), overlay);

    try {
      await flushAsync(outer);
      outer.press({ name: 'a' });
      await flush();
      expect(overlayKeys).toEqual(['a']);

      overlay.close();
      await flushAsync(outer);
      // The second close has nothing left to remove — same state, no throw.
      expect(() => overlay.close()).not.toThrow();
      await flushAsync(outer);
      expect(outer.lastFrame.split('\n')[0]).toBe('BASE');

      outer.press({ name: 'b' });
      await flush();
      expect(baseKeys).toEqual(['b']);
    } finally {
      overlayRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });
});
