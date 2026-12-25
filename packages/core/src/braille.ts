// The braille rasteriser: a dot grid whose cells are U+2800..U+28FF, 2 columns
// × 4 rows of dots per terminal cell. A chart gets 8× the resolution of the
// cell grid and the result is still text — copyable, diffable, selectable.
//
//   0 1          dot (col,row) → bit
// 0 · ·   1  8    0x2800 + bits = the glyph
// 1 · ·   2 16
// 2 · ·   4 32
// 3 · ·  64 128
//
// Lines are CONNECTED: `line` walks every dot between the two points, so a
// sample per column never leaves a gap on a slope.

/** The 8 dot bits, indexed `[row][col]` — row 0..3, col 0..1. */
const DOTS: readonly (readonly [number, number])[] = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

/** A grid of braille cells — `cells` columns wide, `rows` tall (each cell is
 *  2×4 dots, so the dot space is `cells*2` by `rows*4`). */
export interface BrailleGrid {
  /** Columns of cells. */
  readonly cells: number;
  /** Rows of cells. */
  readonly rows: number;
  /** Dot-space width (`cells * 2`). */
  readonly width: number;
  /** Dot-space height (`rows * 4`). */
  readonly height: number;
  /** Light one dot (dot-space coordinates; out of range is ignored). */
  dot(x: number, y: number): void;
  /** Light a straight run of dots from (x0, y0) to (x1, y1) inclusive —
   *  every dot on the way, so consecutive samples join with no gap. */
  line(x0: number, y0: number, x1: number, y1: number): void;
  /** Whether the dot is lit (out of range reads false). */
  has(x: number, y: number): boolean;
  /** The cell grid as strings: `rows` lines of `cells` braille glyphs
   *  (`U+2800`, the blank braille cell, where no dot is lit). */
  lines(): string[];
  /** The cells that carry at least one dot: `{ x, y, char }` in cell
   *  coordinates — what a painter iterates to write to a surface. */
  filled(): { x: number; y: number; char: string }[];
}

/**
 * A braille dot grid `cells × rows` terminal cells. `dots` are lit with `dot`
 * or a connected `line`; `lines()` turns the bits into glyphs. All coordinates
 * are DOT coordinates (0..width-1, 0..height-1) — a chart maps its data there.
 */
export function brailleGrid(cells: number, rows: number): BrailleGrid {
  const width = cells * 2;
  const height = rows * 4;
  // One byte per cell: a bitmask of its 8 dots.
  const bits = new Uint8Array(Math.max(0, cells) * Math.max(0, rows));

  const set = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    bits[Math.floor(y / 4) * cells + Math.floor(x / 2)]! |= DOTS[y % 4]![x % 2]!;
  };

  return {
    cells,
    rows,
    width,
    height,
    dot: set,
    line(x0, y0, x1, y1) {
      // Integer Bresenham over every dot the segment crosses, both ends
      // inclusive — a slope of 4 dots per column is still one unbroken run.
      let x = Math.round(x0);
      let y = Math.round(y0);
      const tx = Math.round(x1);
      const ty = Math.round(y1);
      const dx = Math.abs(tx - x);
      const dy = Math.abs(ty - y);
      const sx = x < tx ? 1 : -1;
      const sy = y < ty ? 1 : -1;
      // A segment with dx < dy steps y and accumulates x — the classic
      // integer form keeps the line symmetric for shallow and steep slopes.
      let err = dx - dy;
      for (;;) {
        set(x, y);
        if (x === tx && y === ty) break;
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; x += sx; }
        if (e2 < dx) { err += dx; y += sy; }
        // Guard: an unbounded loop on a degenerate segment would hang a paint.
        if (Math.abs(x) > width + Math.abs(tx) || Math.abs(y) > height + Math.abs(ty)) break;
      }
    },
    has(x, y) {
      if (x < 0 || y < 0 || x >= width || y >= height) return false;
      const cell = bits[Math.floor(y / 4) * cells + Math.floor(x / 2)]!;
      return (cell & DOTS[y % 4]![x % 2]!) !== 0;
    },
    lines() {
      const out: string[] = [];
      for (let row = 0; row < rows; row++) {
        let line = '';
        for (let col = 0; col < cells; col++) line += String.fromCharCode(0x2800 + bits[row * cells + col]!);
        out.push(line);
      }
      return out;
    },
    filled() {
      const out: { x: number; y: number; char: string }[] = [];
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cells; col++) {
          const b = bits[row * cells + col]!;
          if (b !== 0) out.push({ x: col, y: row, char: String.fromCharCode(0x2800 + b) });
        }
      }
      return out;
    },
  };
}
