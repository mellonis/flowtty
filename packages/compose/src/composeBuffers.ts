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
