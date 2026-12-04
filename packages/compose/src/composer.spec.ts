import { createElement, useEffect, useState } from 'react';
import { describe, expect, test } from 'vitest';
import { Box, Text, render } from '@flowtty/react';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';
import { Buffer, type Backend, type TerminalColorScheme } from '@flowtty/core';
import { createComposer } from './index.js';

// A toast-like root that walks a fixed list of texts, one per macrotask — the
// shape of a message that changes while the region is already settled.
function GrowingToast({ steps }: { steps: readonly string[] }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (step + 1 >= steps.length) return;
    const timer = setTimeout(() => setStep(step + 1), 0);
    return () => clearTimeout(timer);
  }, [step, steps]);
  return createElement(Box, null, createElement(Text, null, steps[step]!));
}

describe('createComposer', () => {
  test('renders two roots side by side, one per region', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 10, height: 4 } } });
    const right = composer.surface({ size: { kind: 'rect', rect: { left: 10, top: 0, width: 10, height: 4 } } });

    const leftRoot = await render(createElement(Box, null, createElement(Text, null, 'left-root!')), left);
    const rightRoot = await render(createElement(Box, null, createElement(Text, null, 'right-root')), right);

    try {
      await flushAsync(outer);

      expect(left.fullScreen).toBe(true);
      expect(right.fullScreen).toBe(true);
      // One 20-column row: the left root owns 0–9, the right root 10–19.
      expect(outer.lastFrame).toBe('left-root!right-root');
      expect(outer.lastBuffer!.get(0, 0).char).toBe('l');
      expect(outer.lastBuffer!.get(9, 0).char).toBe('!');
      expect(outer.lastBuffer!.get(10, 0).char).toBe('r');
      expect(outer.lastBuffer!.get(19, 0).char).toBe('t');
    } finally {
      leftRoot.unmount();
      rightRoot.unmount();
      composer.dispose();
    }
  });

  test('surfaces forward bell/notify/copy to the outer backend, one write per screen', () => {
    const calls: string[] = [];
    const schemeHandlers: ((scheme: TerminalColorScheme) => void)[] = [];
    const outer: Backend = {
      size: () => ({ width: 20, height: 4 }),
      draw: () => {},
      bell: () => { calls.push('bell'); },
      notify: (title, body) => { calls.push(`notify:${title}:${body ?? ''}`); },
      copy: (text) => { calls.push(`copy:${text}`); return true; },
      printStatic: (lines) => { calls.push(`printStatic:${lines.join(',')}`); },
      suspend: () => { calls.push('suspend'); },
      resume: () => { calls.push('resume'); },
      colorScheme: () => ({ scheme: 'dark', background: '#101010' }),
      onColorScheme: (handler) => {
        schemeHandlers.push(handler);
        return () => {
          const at = schemeHandlers.indexOf(handler);
          if (at !== -1) schemeHandlers.splice(at, 1);
        };
      },
      hyperlinks: true,
    };
    const composer = createComposer(outer);
    const surface = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 8, height: 2 } } });

    surface.bell();
    surface.notify('title', 'body');
    const copied = surface.copy('hello');
    surface.printStatic(['a', 'b']);
    surface.suspend();
    surface.resume();

    expect(copied).toBe(true);
    expect(calls).toEqual([
      'bell',
      'notify:title:body',
      'copy:hello',
      'printStatic:a,b',
      'suspend',
      'resume',
    ]);

    // Capabilities read through the surface, not a mirror that would go stale.
    expect(surface.hyperlinks).toBe(true);
    expect(surface.colorScheme()).toEqual({ scheme: 'dark', background: '#101010' });
    const seen: TerminalColorScheme[] = [];
    const stop = surface.onColorScheme((scheme) => seen.push(scheme));
    for (const handler of [...schemeHandlers]) handler({ scheme: 'light' });
    expect(seen).toEqual([{ scheme: 'light' }]);
    stop();
    expect(schemeHandlers).toHaveLength(0);

    // A disposed surface is silent: no forwarding, and copy reports nothing written.
    surface.dispose?.();
    surface.bell();
    surface.notify('title');
    expect(surface.copy('after')).toBe(false);
    surface.printStatic(['c']);
    surface.suspend();
    surface.resume();
    expect(calls).toHaveLength(6);
    // A subscription made on a dead surface is a no-op, and the outer is told
    // nothing when the surface goes away.
    surface.onColorScheme(() => {});
    expect(schemeHandlers).toHaveLength(0);

    composer.dispose();
  });

  test('two draws in one tick compose exactly once', async () => {
    let draws = 0;
    const outer: Backend = {
      size: () => ({ width: 10, height: 2 }),
      draw: () => { draws += 1; },
    };
    const composer = createComposer(outer);
    const left = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 5, height: 2 } } });
    const right = composer.surface({ size: { kind: 'rect', rect: { left: 5, top: 0, width: 5, height: 2 } } });

    left.draw(new Buffer(5, 2));
    right.draw(new Buffer(5, 2));
    expect(draws).toBe(0);
    await flush();
    expect(draws).toBe(1);

    composer.dispose();
  });

  test('a moved region clips its stale buffer to the new rect', async () => {
    const outer = new TestBackend(12, 2);
    const composer = createComposer(outer);
    const surface = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 12, height: 2 } } });

    const stale = new Buffer(12, 2);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 12; x++) stale.set(x, y, 'ABCDEFGHIJKL'[x]!);
    surface.draw(stale);
    await flush();
    expect(outer.lastFrame.split('\n')[0]).toBe('ABCDEFGHIJKL');

    // No root repainted the surface (a suspended one would not); the region
    // shrank anyway, and the larger buffer must not paint past the new rect.
    surface.move({ left: 4, top: 0, width: 3, height: 1 });
    await flush();
    expect(outer.lastFrame).toBe('    ABC');

    composer.dispose();
  });

  test('a region with non-finite geometry is clamped to finite cells', async () => {
    const outer = new TestBackend(10, 2);
    const composer = createComposer(outer);
    const surface = composer.surface({
      size: { kind: 'rect', rect: { left: Number.POSITIVE_INFINITY, top: Number.NaN, width: Number.POSITIVE_INFINITY, height: Number.POSITIVE_INFINITY } },
    });

    expect(surface.size()).toEqual({ width: 0, height: 0 });
    // Infinity must never reach `new Buffer`: composing still works.
    surface.draw(new Buffer(2, 1));
    await flush();
    expect(outer.lastBuffer!.width).toBe(10);
    expect(outer.lastBuffer!.height).toBe(2);

    composer.dispose();
  });

  test('a fit region re-measures and grows when its content grows', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const surface = composer.surface({ size: { kind: 'fit', maxWidth: 20 } });
    const widths: number[] = [];
    surface.onResize?.(() => widths.push(surface.size().width));

    const root = await render(createElement(GrowingToast, { steps: ['hi', 'a longer message'] }), surface);

    try {
      await flushAsync(outer);

      const grown = 'a longer message'.length;
      expect(outer.frames).toContain('hi');
      expect(outer.frames).toContain('a longer message');
      expect(outer.frames.lastIndexOf('hi')).toBeLessThan(outer.frames.lastIndexOf('a longer message'));
      expect(outer.lastFrame).toBe('a longer message');
      // The region re-measured past the width it had settled at.
      expect(surface.size().width).toBe(grown);
      expect(widths.at(-1)).toBe(grown);
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  test('a fit region near the right edge is capped by the screen remainder', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const surface = composer.surface({ size: { kind: 'fit', maxWidth: 40 } });
    // Ten columns remain between this origin and the right edge.
    surface.move({ left: 10, top: 0, width: 0, height: 0 });

    const root = await render(createElement(Box, null, createElement(Text, null, 'a longer message')), surface);

    try {
      await flushAsync(outer);
      // The cap is the remainder, not the whole screen: a 16-wide content
      // settles at 10 instead of laying out into cells the composer clips.
      expect(surface.size().width).toBe(10);
      expect(surface.origin().x + surface.size().width).toBeLessThanOrEqual(20);
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  test('a fit region that shrank grows back to its content under the cap', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const surface = composer.surface({ size: { kind: 'fit', maxWidth: 20 } });
    const widths: number[] = [];
    surface.onResize?.(() => widths.push(surface.size().width));

    const root = await render(
      createElement(GrowingToast, { steps: ['a longer message', 'hi', 'a longer message'] }),
      surface,
    );

    try {
      const grown = 'a longer message'.length;
      // The toast advances on its own macrotasks and the fit measure/settle
      // machine runs over microtasks between them: one `flushAsync` window can
      // close between steps under parallel load. Wait for the final grow-back
      // instead of trusting a single settle window; the assertions stay the same.
      const grewBack = (): boolean =>
        widths.indexOf('hi'.length) !== -1
        && widths.lastIndexOf(grown) > widths.indexOf('hi'.length);
      for (let i = 0; i < 20 && !grewBack(); i++) {
        await flushAsync(outer);
      }

      expect(outer.frames).toContain('a longer message');
      expect(outer.frames).toContain('hi');
      // Settled small, then grew back within the cap.
      expect(widths).toContain('hi'.length);
      expect(widths.indexOf('hi'.length)).toBeLessThan(widths.lastIndexOf(grown));
      expect(surface.size().width).toBe(grown);
      expect(outer.lastFrame).toBe('a longer message');
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  test('a settled fit region moved toward the edge re-settles at the new cap', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const surface = composer.surface({ size: { kind: 'fit', maxWidth: 20 } });

    const root = await render(createElement(Box, null, createElement(Text, null, 'a longer message')), surface);

    try {
      await flushAsync(outer);
      expect(surface.size().width).toBe('a longer message'.length);

      // Ten columns remain between the new origin and the right edge: the
      // region owns its size, but the room at the new origin is its new cap,
      // and a settled 17-wide region must re-settle into it.
      surface.move({ left: 10, top: 0, width: 0, height: 0 });
      await flushAsync(outer);

      expect(surface.size().width).toBeLessThanOrEqual(10);
      expect(surface.origin().x + surface.size().width).toBeLessThanOrEqual(20);
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  test('a rect region that overhangs shrinks to the remainder on an outer resize', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    // Created overhanging the right and bottom edges (five columns and one row
    // of it are off-screen; the composer clips them for now).
    const surface = composer.surface({ size: { kind: 'rect', rect: { left: 15, top: 1, width: 10, height: 4 } } });
    expect(surface.size()).toEqual({ width: 10, height: 4 });

    outer.resize(18, 3);
    await flush();

    // The resize shrinks it to what fits between its origin and the new edge:
    // 18 - 15 columns, 3 - 1 rows. The root hears the smaller size and re-lays
    // out into it.
    expect(surface.size()).toEqual({ width: 3, height: 2 });

    composer.dispose();
  });
});
