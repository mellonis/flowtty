import { createElement } from 'react';
import { describe, expect, test } from 'vitest';
import { Buffer } from '@flowtty/core';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import { selectionText } from '@flowtty/core/host';
import { Box, Text, render } from '@flowtty/react';
import { createComposer } from './Composer.js';
import { composeBuffers } from './composeBuffers.js';

describe('composeBuffers', () => {
  test('a higher layer paints over the one below', () => {
    const below = new Buffer(5, 1);
    for (let x = 0; x < 5; x++) below.set(x, 0, String.fromCharCode(97 + x), { dim: true });
    const above = new Buffer(5, 1);
    above.set(1, 0, 'X', { fg: 'red' });
    above.set(3, 0, 'Y', { bold: true });

    const composed = composeBuffers(5, 1, [
      { buffer: below, origin: { x: 0, y: 0 } },
      { buffer: above, origin: { x: 0, y: 0 } },
    ]);

    expect(composed.toString()).toBe(' X Y');
    // The top layer wins cell by cell, styles included. A surface buffer is
    // opaque: its blank cells cover the layer below just as its glyphs do.
    expect(composed.get(1, 0).style).toEqual({ fg: 'red' });
    expect(composed.get(3, 0).style).toEqual({ bold: true });
    expect(composed.get(0, 0)).toEqual({ char: ' ', style: {} });
  });

  test('a layer is clipped to its rect and the screen', () => {
    const source = new Buffer(6, 2);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 6; x++) source.set(x, y, 'x');

    // The buffer is larger than the clip: only columns 2-3 of row 0 paint.
    const clipped = composeBuffers(5, 2, [{
      buffer: source,
      origin: { x: 1, y: 0 },
      clip: { left: 2, top: 0, width: 2, height: 1 },
    }]);
    expect(clipped.toString()).toBe('  xx');
    expect(clipped.get(1, 0).char).toBe(' ');
    expect(clipped.get(4, 0).char).toBe(' ');
    expect(clipped.get(3, 1).char).toBe(' ');

    // No clip: the screen's left edge drops the buffer's first columns.
    const offscreen = composeBuffers(5, 1, [{ buffer: source, origin: { x: -2, y: 0 } }]);
    expect(offscreen.toString()).toBe('xxxx');

    // A wide cluster that cannot fit is dropped rather than cut in half.
    const wide = new Buffer(4, 1);
    wide.set(0, 0, '界');
    const oneCell = composeBuffers(1, 1, [{ buffer: wide, origin: { x: 0, y: 0 } }]);
    expect(oneCell.get(0, 0).char).toBe(' ');
  });

  test('a scrim dims the cells below it and nothing outside its rect', () => {
    const below = new Buffer(6, 1);
    for (let x = 0; x < 6; x++) below.set(x, 0, String.fromCharCode(97 + x), { fg: 'green', bold: true });

    // The scrim's own buffer is one cell wide; its rect (the clip) is three, so
    // two cells of the layer below stay visible under the dim.
    const scrim = new Buffer(1, 1);
    scrim.set(0, 0, 'Z');

    const composed = composeBuffers(6, 1, [
      { buffer: below, origin: { x: 0, y: 0 } },
      { buffer: scrim, origin: { x: 2, y: 0 }, scrim: true, clip: { left: 2, top: 0, width: 3, height: 1 } },
    ]);

    // The scrim blits last over its own first cell.
    expect(composed.get(2, 0)).toEqual({ char: 'Z', style: {} });
    // Inside the rect, content below is dimmed — bold dropped, one uniform rule.
    expect(composed.get(3, 0)).toEqual({ char: 'd', style: { fg: 'green', dim: true } });
    expect(composed.get(4, 0)).toEqual({ char: 'e', style: { fg: 'green', dim: true } });
    // Outside the rect, nothing changed.
    expect(composed.get(1, 0)).toEqual({ char: 'b', style: { fg: 'green', bold: true } });
    expect(composed.get(5, 0)).toEqual({ char: 'f', style: { fg: 'green', bold: true } });
  });

  test("a fit region's size is its content under the caps", async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const surface = composer.surface({ size: { kind: 'fit', maxWidth: 10 } });
    const relaid: number[] = [];
    surface.onResize?.(() => relaid.push(surface.size().width));

    const root = await render(
      createElement(Box, null, createElement(Text, null, 'x'.repeat(20))),
      surface,
    );

    try {
      await flushAsync(outer);

      // The measuring pass lays the root out 20 wide; the cap then settles the
      // region at 10 and the root re-lays out there.
      expect(surface.size().width).toBe(10);
      expect(relaid).toContain(10);
      expect(outer.lastFrame).toBe('xxxxxxxxxx');
      expect(outer.lastBuffer!.get(10, 0).char).toBe(' ');
    } finally {
      root.unmount();
      composer.dispose();
    }
  });

  test('the wrap marks travel with their rows: what a drag copies joins back into the line it was', () => {
    // A soft-wrapped paragraph painted as 'hello' / 'world', the wrap dropping
    // one space (`join`). The mark is what `selectionText` reads to put the
    // paragraph back together — without it the copy comes back as two lines.
    const source = new Buffer(10, 2);
    'hello'.split('').forEach((ch, x) => source.set(x + 1, 0, ch));
    'world'.split('').forEach((ch, x) => source.set(x + 1, 1, ch));
    source.markContinuation({ y: 0, x0: 1, x1: 6, join: ' ' });

    const composed = composeBuffers(14, 3, [{ buffer: source, origin: { x: 2, y: 1 } }]);

    // The mark lands where its row's cells did — shifted by the layer's origin.
    expect(composed.continuationsAt(1)).toEqual([{ y: 1, x0: 3, x1: 8, join: ' ' }]);
    expect(selectionText(composed, {
      anchor: { x: 3, y: 1 }, head: { x: 7, y: 2 }, clip: { left: 0, top: 0, width: 14, height: 3 }, excluded: [],
    })).toBe('hello world');
  });

  test('a wrap mark the clip cut is dropped — its rows no longer say where their text ends', () => {
    const source = new Buffer(10, 2);
    'hello'.split('').forEach((ch, x) => source.set(x + 1, 0, ch));
    'world'.split('').forEach((ch, x) => source.set(x + 1, 1, ch));
    source.markContinuation({ y: 0, x0: 1, x1: 6, join: ' ' });

    const composed = composeBuffers(14, 2, [{
      buffer: source, origin: { x: 0, y: 0 }, clip: { left: 4, top: 0, width: 6, height: 2 },
    }]);

    // The mark's span (1..6) runs left of the clip (4..10): nothing carries.
    expect(composed.continuationsAt(0)).toEqual([]);
  });
});
