import { describe, expect, test } from 'vitest';
import { brailleGrid } from './braille.js';

describe('brailleGrid', () => {
  test('a cell is 2×4 dots; the bits are the U+2800 block', () => {
    const g = brailleGrid(1, 1);
    expect([g.width, g.height]).toEqual([2, 4]);
    expect(g.lines()).toEqual(['⠀']);
    g.dot(0, 0);                 // bit 1
    expect(g.lines()).toEqual(['⠁']);
    g.dot(1, 0);                 // bit 8
    expect(g.lines()).toEqual(['⠉']);
    g.dot(0, 3);                 // bit 64
    expect(g.lines()).toEqual(['⡉']);
    const full = brailleGrid(1, 1);
    for (let x = 0; x < 2; x++) for (let y = 0; y < 4; y++) full.dot(x, y);
    expect(full.lines()).toEqual(['⣿']);
  });

  test('out-of-range dots are ignored, both on write and on read', () => {
    const g = brailleGrid(2, 1);
    g.dot(-1, 0); g.dot(4, 0); g.dot(0, 4); g.dot(0, -1);
    expect(g.lines()).toEqual(['⠀⠀']);   // 2 cells → 2 glyphs
    expect(g.has(-1, 0)).toBe(false);
    expect(g.has(0, 0)).toBe(false);
  });

  test('line lights EVERY dot between two points — a slope leaves no gap', () => {
    const g = brailleGrid(4, 2);
    g.line(0, 0, 7, 7);          // a 45° diagonal across the dot grid
    for (let i = 0; i <= 7; i++) expect(g.has(i, i), `dot ${i}`).toBe(true);
    // A steep slope: 1 column, 3 rows per step — nothing on the way is blank.
    const steep = brailleGrid(3, 2);
    steep.line(0, 0, 5, 7);
    for (let x = 0; x <= 5; x++) {
      const ys = [0, 1, 2, 3, 4, 5, 6, 7].filter((y) => steep.has(x, y));
      expect(ys.length, `column ${x} has a dot`).toBeGreaterThan(0);
    }
  });

  test('a single dot line lights just that dot; a reversed line is the same line', () => {
    const a = brailleGrid(3, 1); a.line(2, 1, 2, 1);
    expect(a.filled()).toEqual([{ x: 1, y: 0, char: expect.any(String) }]);
    const b = brailleGrid(3, 1); const c = brailleGrid(3, 1);
    b.line(0, 0, 5, 3); c.line(5, 3, 0, 0);
    expect(b.lines()).toEqual(c.lines());
  });

  test('filled() lists only the cells that carry a dot, in cell coordinates', () => {
    const g = brailleGrid(3, 1);
    g.dot(2, 0);                 // cell col 1
    g.dot(5, 3);                 // cell col 2
    expect(g.filled().map((c) => c.x)).toEqual([1, 2]);
    expect(g.filled().map((c) => c.y)).toEqual([0, 0]);
    expect(g.filled().map((c) => c.char)).toEqual(['⠁', '⢀']);   // dot (0,0)=1; dot col 1 row 3 = 0x80
  });

  test('lines() returns rows of the grid width', () => {
    const g = brailleGrid(5, 3);
    const rows = g.lines();
    expect(rows).toHaveLength(3);
    for (const r of rows) expect([...r]).toHaveLength(5);
  });
});
