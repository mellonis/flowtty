import { Buffer, clusterWidth, type Style } from '@flowtty/core';
import type { Rect } from './types.js';

/**
 * One buffer placed on the composed screen by {@link composeBuffers}. Layers
 * arrive back-to-front: a later layer paints over an earlier one.
 */
export interface BufferLayer {
  buffer: Buffer;
  /** Where the buffer's (0, 0) sits on the screen. */
  origin: { x: number; y: number };
  /**
   * Dim every cell below this layer before blitting it — the compositor's
   * scrim. Applied inside the layer's rect (its `clip`, or its buffer extent).
   */
  scrim?: boolean;
  /**
   * The screen rectangle this layer may paint into, in screen coordinates.
   * Intersected with the screen; omitted means the screen is the only bound.
   */
  clip?: Rect;
}

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Compose `layers` into a fresh `width × height` buffer. Pure: no composer
 * state, no timers — the same inputs always produce the same frame.
 *
 * Each layer is blitted at its origin, clipped to its `clip` rect intersected
 * with the screen. A `scrim` layer first dims the cells already below it inside
 * its own rect, then blits itself. The dim rule is the one `Box backdrop="dim"`
 * uses: drop `bold`, set `dim` — applied uniformly, no per-colour cases.
 */
export function composeBuffers(width: number, height: number, layers: BufferLayer[]): Buffer {
  // Infinity must never reach `new Buffer`: an unbounded request has no cells.
  const screenWidth = cellSize(width);
  const screenHeight = cellSize(height);
  const screen = new Buffer(screenWidth, screenHeight);
  for (const layer of layers) {
    if (layer.scrim === true) dimBelow(screen, ownRect(layer, screenWidth, screenHeight));
    blit(screen, layer, screenWidth, screenHeight);
  }
  return screen;
}

function cellSize(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

// Where the layer's buffer lands: origin + buffer extent, bounded by the screen
// and by the clip when there is one.
function paintBounds(layer: BufferLayer, screenWidth: number, screenHeight: number): Bounds {
  const clip = layer.clip;
  return {
    left: Math.max(0, clip === undefined ? 0 : clip.left, layer.origin.x),
    top: Math.max(0, clip === undefined ? 0 : clip.top, layer.origin.y),
    right: Math.min(screenWidth, clip === undefined ? screenWidth : clip.left + clip.width, layer.origin.x + layer.buffer.width),
    bottom: Math.min(screenHeight, clip === undefined ? screenHeight : clip.top + clip.height, layer.origin.y + layer.buffer.height),
  };
}

// The rectangle a scrim dims: its clip (the region it owns) or, without one,
// the screen extent of its own buffer.
function ownRect(layer: BufferLayer, screenWidth: number, screenHeight: number): Bounds {
  const clip = layer.clip;
  return {
    left: Math.max(0, clip === undefined ? layer.origin.x : clip.left),
    top: Math.max(0, clip === undefined ? layer.origin.y : clip.top),
    right: Math.min(screenWidth, clip === undefined ? layer.origin.x + layer.buffer.width : clip.left + clip.width),
    bottom: Math.min(screenHeight, clip === undefined ? layer.origin.y + layer.buffer.height : clip.top + clip.height),
  };
}

function blit(screen: Buffer, layer: BufferLayer, screenWidth: number, screenHeight: number): void {
  const { left, top, right, bottom } = paintBounds(layer, screenWidth, screenHeight);
  if (left >= right || top >= bottom) return;
  const { buffer, origin } = layer;
  for (let y = top; y < bottom; y++) {
    const sourceY = y - origin.y;
    for (let x = left; x < right; x++) {
      const sourceX = x - origin.x;
      const cell = buffer.get(sourceX, sourceY);
      if (cell.char === '') {
        // The lead of this wide cluster sits left of the drawable region; half a
        // glyph cannot be shown, so leave a blank in the cluster's style.
        if (x === left) screen.set(x, y, ' ', cell.style);
        continue;
      }
      // A wide cluster whose second column would fall outside the region is
      // dropped as a whole rather than painted across the clip.
      const char = clusterWidth(cell.char) === 2 && x + 1 >= right ? ' ' : cell.char;
      screen.set(x, y, char, cell.style);
    }
  }
  // The wrap marks travel with the rows they describe (Buffer.markContinuation):
  // a soft-wrapped paragraph must come back from a copy as the one line it was
  // written as, and what a drag copies is the composed screen — `selectionText`
  // reads the marks to put it back together. A mark whose span the clip cut is
  // dropped: its rows no longer say where their painted text ends.
  carryMarks(screen, buffer, origin.x, origin.y, left, top, right, bottom);
}

/**
 * Re-mark the wrap continuations of a source frame onto another one, over the
 * rows the destination took from it: a source cell at (x, y) sits at
 * (x + offX, y + offY) here, and the destination's own painted area bounds the
 * marks no tighter than its cells. Marks of layers painted earlier are left
 * alone — `rowContinuation` checks a mark against the rows' spans, so one whose
 * span a later layer overpainted matches nothing and is dropped by that check.
 */
function carryMarks(
  screen: Buffer,
  buffer: Buffer,
  offX: number,
  offY: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
): void {
  for (let y = top; y < bottom; y++) {
    for (const mark of buffer.continuationsAt(y - offY)) {
      const x0 = mark.x0 + offX;
      const x1 = mark.x1 + offX;
      if (x0 < left || x1 > right) continue;
      screen.markContinuation({ y, x0, x1, join: mark.join });
    }
  }
}

function dimBelow(screen: Buffer, rect: Bounds): void {
  for (let y = rect.top; y < rect.bottom; y++) {
    for (let x = rect.left; x < rect.right; x++) {
      const cell = screen.get(x, y);
      // A continuation carries its lead's style; the lead's dim write covers it.
      if (cell.char === '') continue;
      // Dimming must not reach past the rect: a wide cluster straddling the
      // right edge stays as it is rather than restyling its other half.
      if (clusterWidth(cell.char) === 2 && x + 1 >= rect.right) continue;
      screen.set(x, y, cell.char, dimStyle(cell.style));
    }
  }
}

// The same one-step dim a Box's `backdrop="dim"` applies: bold is dropped
// (terminals render bold+dim inconsistently), everything else is kept.
function dimStyle(style: Style): Style {
  const { bold: _bold, ...rest } = style;
  return { ...rest, dim: true };
}

/**
 * One frame one painter drew into a surface that layers: its content bound is
 * the rectangle the frame actually inked (empties trimmed at both ends), and
 * is the layer's footprint for both composition and pointer ownership. `null`
 * means the frame painted nothing at all — it neither covers nor owns cells.
 */
export interface ContentLayer {
  frame: Buffer;
  bounds: Rect | null;
}

/**
 * Compose one surface's layers: bottom layer first, each painting its content
 * bound (blanks inside it included — the bound is the layer's area), clipped
 * to the surface. Nothing else changes: a surface with a single layer composes
 * to that layer alone. Pure, like {@link composeBuffers}.
 */
export function composeLayers(width: number, height: number, layers: readonly ContentLayer[]): Buffer {
  const screen = new Buffer(width, height);
  for (const layer of layers) {
    const bounds = layer.bounds;
    if (bounds === null) continue;
    const left = Math.max(0, bounds.left);
    const top = Math.max(0, bounds.top);
    const right = Math.min(width, bounds.left + bounds.width);
    const bottom = Math.min(height, bounds.top + bounds.height);
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const cell = layer.frame.get(x, y);
        if (cell.char === '') {
          // The lead of a wide cluster sits left of the bound; half a glyph
          // cannot show, so leave a blank in its style.
          if (x === left) screen.set(x, y, ' ', cell.style);
          continue;
        }
        const char = clusterWidth(cell.char) === 2 && x + 1 >= right ? ' ' : cell.char;
        screen.set(x, y, char, cell.style);
      }
    }
    // The rows' wrap marks go where their cells went (see `carryMarks`): what a
    // drag copies is this frame, and `selectionText` reads the marks.
    carryMarks(screen, layer.frame, 0, 0, left, top, right, bottom);
  }
  return screen;
}

/** The rectangle a frame actually inked — its non-blank cells' bounding box
 *  — or null when the frame is all blanks. */
export function contentBounds(frame: Buffer): Rect | null {
  let left = frame.width;
  let top = frame.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < frame.height; y++) {
    for (let x = 0; x < frame.width; x++) {
      const cell = frame.get(x, y);
      if (cell.char === ' ' && styleIsEmpty(cell.style)) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

// A plain blank is the common case and must not allocate to say so — this runs
// per cell.
function styleIsEmpty(style: Style): boolean {
  for (const key in style) {
    if (Object.prototype.hasOwnProperty.call(style, key)) return false;
  }
  return true;
}
