// `Rect` is core's own geometry type (`@flowtty/core/host`); compose re-exports
// it rather than redefining what a rectangle is.
import type { Rect } from '@flowtty/core/host';
export type { Rect };

/**
 * How a region gets its size.
 *
 * - `rect` — the composer assigns the geometry (screen zones).
 * - `fit` — the root sizes to its content under the composer's caps (overlays,
 *   popups, toasts). The root lays out at the available width and unbounded
 *   height; the region settles at its painted content, capped by `maxWidth` /
 *   `maxHeight` (and by the screen when a cap is absent).
 */
export type RegionSize =
  | { kind: 'rect'; rect: Rect }
  | { kind: 'fit'; maxWidth?: number; maxHeight?: number };

/** What `Composer.surface()` is given. */
export interface SurfaceSpec {
  size: RegionSize;
}

/** Options for `createComposer()`. */
export interface ComposerOptions {
  /**
   * Release the keyboard claim when the same control chord (Ctrl/Meta, never a
   * typed character) is consumed twice in quick succession, so a surface that
   * swallows everything cannot trap the terminal. The pair must be
   * uninterrupted: any other consumed key clears the window. On by default.
   */
  breakGlass?: boolean;
  /** The window for the break-glass chord, in milliseconds. Default 400. */
  breakGlassMs?: number;
}
