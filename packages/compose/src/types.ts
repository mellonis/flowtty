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

/**
 * What a composed drag copied — the composer's counterpart of the single-root
 * `CopyEvent`. `delivered` says whether the outer backend wrote a clipboard
 * sequence, not whether the clipboard changed (no terminal answers that), so a
 * `false` is the app's cue to fall back on `pbcopy` / `wl-copy` / `clip.exe`.
 */
export interface ComposerCopyEvent {
  /** The text that was copied, exactly as it went to the outer backend. */
  text: string;
  /** Whether `outer.copy` reported that a clipboard sequence was written. */
  delivered: boolean;
  /** A finished drag is the only composed copy source today. */
  source: 'selection';
}

/**
 * What a composer-level app callback that threw is reported as — the compose
 * counterpart of the single-root `onError` info.
 */
export interface ComposerErrorInfo {
  error: unknown;
  /** The callback that threw. `onCopy` is the only one today. */
  source: 'callback';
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
  /**
   * A composed drag finished and selected text. Fires once per gesture, after
   * the frame is on screen and never from inside `draw()`, whether or not the
   * outer backend accepted the text (`delivered`) — the same "fires either way"
   * rule as the single-root `onCopy`. An empty selection fires nothing.
   */
  onCopy?: (event: ComposerCopyEvent) => void;
  /**
   * A composer-level app callback threw — today that is `onCopy`. The composer
   * runs it on the key path (a mouseup resolves the drag), so the error is
   * caught there rather than left to escape as an uncaughtException, and handed
   * here with `source: 'callback'` — the same source a throwing single-root
   * `onCopy` reports. Without this option the error is written to stderr. An
   * `onError` that throws is swallowed the same way. Whatever the callback
   * does, the key that came with it still reaches the surfaces.
   */
  onError?: (info: ComposerErrorInfo) => void;
}
