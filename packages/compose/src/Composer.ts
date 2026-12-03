import {
  Buffer,
  UNKNOWN_COLOR_SCHEME,
  type Backend,
  type Key,
  type TerminalColorScheme,
} from '@flowtty/core';
import { composeBuffers, type BufferLayer } from './composeBuffers.js';
import type { ComposerOptions, Rect, RegionSize, SurfaceSpec } from './types.js';

// One id per surface process-wide, so a log line naming an id stays unambiguous
// when several composers are alive.
let nextSurfaceId = 1;

/**
 * One render root's view of the screen: a `Backend` the existing `render()`
 * mounts on unchanged. A surface owns its region entirely (`fullScreen: true`);
 * screen-global writes go to the outer backend in call order.
 *
 * The six write methods are always present here — a surface is the one hop the
 * composer owns — so callers never have to feature-detect *their own* backend.
 */
export interface Surface extends Backend {
  readonly id: number;
  /** Where the region's (0, 0) sits on the composed screen. */
  origin(): { x: number; y: number };
  /** Move a rect surface's region; the root re-lays out at the new size. */
  move(rect: Rect): void;
  bell(): void;
  notify(title: string, body?: string): void;
  copy(text: string): boolean;
  printStatic(lines: string[]): void;
  suspend(): void;
  resume(): void;
  /** The outer terminal's scheme, or `{ scheme: 'unknown' }` when it has none. */
  colorScheme(): TerminalColorScheme;
  /** Forwarded to the outer backend; a no-op where it cannot report a scheme. */
  onColorScheme(handler: (scheme: TerminalColorScheme) => void): () => void;
  /** The outer backend's OSC 8 capability; false when it has none. */
  readonly hyperlinks: boolean;
}

/** The composing layer over an outer `Backend`. */
export interface Composer {
  /** Add a base-layer region and return the surface a root renders into. */
  surface(spec: SurfaceSpec): Surface;
  /** The surface keyboard focus currently belongs to. */
  readonly focused: Surface;
  /** Give keyboard focus to a surface this composer owns. */
  focus(surface: Surface): void;
  /** Detach every surface and stop composing. The outer backend is left alone. */
  dispose(): void;
}

interface ResolvedOptions {
  breakGlass: boolean;
  breakGlassMs: number;
}

/** Wrap an outer `Backend` and compose the regions its surfaces paint into. */
export function createComposer(outer: Backend, options: ComposerOptions = {}): Composer {
  return new ComposerImpl(outer, {
    breakGlass: options.breakGlass ?? true,
    breakGlassMs: options.breakGlassMs ?? 400,
  });
}

class ComposerImpl implements Composer {
  readonly outer: Backend;
  /** Resolved for the routing layer that adds claims and the break-glass chord. */
  readonly options: ResolvedOptions;
  private readonly surfaces: ComposerSurface[] = [];
  private focusedSurface: ComposerSurface | null = null;
  private disposed = false;
  private compositionQueued = false;
  private unsubResize: (() => void) | undefined;

  constructor(outer: Backend, options: ResolvedOptions) {
    this.outer = outer;
    this.options = options;
    // A resize changes the screen the regions are placed on: compose again.
    // Regions whose own size changed hear `onResize` from their surface.
    this.unsubResize = outer.onResize?.(() => this.handleOuterResize());
  }

  surface(spec: SurfaceSpec): Surface {
    this.assertUsable('surface()');
    const surface = new ComposerSurface(nextSurfaceId++, this, this.outer, spec.size);
    this.surfaces.push(surface);
    if (this.focusedSurface === null) this.focusedSurface = surface;
    return surface;
  }

  get focused(): Surface {
    if (this.focusedSurface === null) throw new Error('@flowtty/compose: no surface to focus');
    return this.focusedSurface;
  }

  focus(surface: Surface): void {
    this.assertUsable('focus()');
    const target = this.surfaces.find((candidate) => candidate === surface);
    if (target === undefined) {
      throw new Error('@flowtty/compose: focus() got a surface this composer does not own');
    }
    this.focusedSurface = target;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubResize?.();
    this.unsubResize = undefined;
    // Mark every mounted surface dead so its writes go quiet; roots that later
    // unmount call surface.dispose() again, which is a no-op by then.
    for (const surface of [...this.surfaces]) surface.dispose();
    this.surfaces.length = 0;
    this.focusedSurface = null;
  }

  /** Internal: coalesce every draw/move in one tick into ONE composed frame. */
  scheduleCompose(): void {
    if (this.disposed || this.compositionQueued) return;
    this.compositionQueued = true;
    queueMicrotask(() => {
      this.compositionQueued = false;
      if (!this.disposed) this.compose();
    });
  }

  /** Internal: a surface left the base layer; its region is no longer painted. */
  detach(surface: ComposerSurface): void {
    const index = this.surfaces.indexOf(surface);
    if (index === -1) return;
    this.surfaces.splice(index, 1);
    if (this.focusedSurface === surface) this.focusedSurface = this.surfaces[0] ?? null;
    this.scheduleCompose();
  }

  /** Internal: whether the whole composing layer has been disposed. */
  isDisposed(): boolean {
    return this.disposed;
  }

  private handleOuterResize(): void {
    // A resize handler may unmount a root (and dispose its surface), which
    // edits the list — walk a snapshot.
    for (const surface of [...this.surfaces]) surface.notifyOuterResize();
    this.scheduleCompose();
  }

  private compose(): void {
    const { width, height } = this.screenSize();
    // Layers are the surfaces in creation order: a later region paints over an
    // earlier one. Each layer carries its own region rect as the clip, so a
    // buffer painted for an older (larger) rect cannot spill into a neighbour.
    const layers: BufferLayer[] = [];
    for (const surface of this.surfaces) {
      const buffer = surface.lastDrawnBuffer();
      if (buffer === null) continue;
      const rect = surface.regionRect();
      layers.push({ buffer, origin: { x: rect.left, y: rect.top }, clip: rect });
    }
    this.outer.draw(composeBuffers(width, height, layers));
  }

  private screenSize(): { width: number; height: number } {
    const size = this.outer.size();
    let contentWidth = 0;
    let contentHeight = 0;
    for (const surface of this.surfaces) {
      const rect = surface.regionRect();
      contentWidth = Math.max(contentWidth, rect.left + rect.width);
      contentHeight = Math.max(contentHeight, rect.top + rect.height);
    }
    // Infinity means "as tall as the content" (an unbounded outer); it must
    // never reach `new Buffer`.
    return {
      width: Number.isFinite(size.width) ? Math.max(0, Math.floor(size.width)) : Math.max(0, contentWidth),
      height: Number.isFinite(size.height) ? Math.max(0, Math.floor(size.height)) : Math.max(0, contentHeight),
    };
  }

  private assertUsable(operation: string): void {
    if (this.disposed) throw new Error(`@flowtty/compose: ${operation} on a disposed composer`);
  }
}

class ComposerSurface implements Surface {
  readonly id: number;
  readonly fullScreen: boolean = true;
  readonly hyperlinks: boolean;
  /** Internal: placement on the composed screen, read by the composer. */
  rect: Rect;

  private readonly composer: ComposerImpl;
  private readonly outer: Backend;
  private readonly kind: RegionSize['kind'];
  private readonly maxWidth: number | undefined;
  private readonly maxHeight: number | undefined;
  private buffer: Buffer | null = null;
  private disposed = false;
  private fitWidth = 0;
  /**
   * A fit surface's measuring cycle. The root is only visible at the width it
   * lays out at, so growth past the settled width is invisible in a normal
   * draw; `measure` is the wide layout that reveals it, `settle` the re-layout
   * at the measured width.
   */
  private fitPhase: 'normal' | 'measure' | 'settle' = 'normal';
  /** The width the next phase-relevant draw will carry. */
  private fitExpectedWidth = 0;
  /** The size last handed to `onResize` subscribers. */
  private notifiedWidth: number;
  private notifiedHeight: number;
  /** A fit region changed size but no subscriber has heard it yet. */
  private resizePending = false;
  private resizeQueued = false;
  private readonly keyHandlers = new Set<(key: Key) => unknown>();
  private readonly resizeHandlers = new Set<() => void>();
  private readonly schemeUnsubs = new Set<() => void>();

  constructor(id: number, composer: ComposerImpl, outer: Backend, size: RegionSize) {
    this.id = id;
    this.composer = composer;
    this.outer = outer;
    this.kind = size.kind;
    this.maxWidth = size.kind === 'fit' ? size.maxWidth : undefined;
    this.maxHeight = size.kind === 'fit' ? size.maxHeight : undefined;
    this.hyperlinks = outer.hyperlinks === true;
    if (size.kind === 'fit') {
      this.rect = { left: 0, top: 0, width: 0, height: 0 };
      // The measuring pass uses the whole available width so the content's own
      // width is visible before the cap; the region settles at min(content, cap).
      this.fitWidth = this.measureWidth();
      this.notifiedWidth = this.fitWidth;
      this.notifiedHeight = Number.POSITIVE_INFINITY;
    } else {
      this.rect = normalizeRect(size.rect);
      this.notifiedWidth = this.rect.width;
      this.notifiedHeight = this.rect.height;
    }
  }

  size(): { width: number; height: number } {
    return this.kind === 'fit'
      // A fit region's height is always unbounded: the root paints as tall as
      // its content (`contentHeight`), and the region clips to the cap below.
      ? { width: this.fitWidth, height: Number.POSITIVE_INFINITY }
      : { width: this.rect.width, height: this.rect.height };
  }

  draw(buffer: Buffer): void {
    if (!this.alive) return;
    this.buffer = buffer;
    if (this.kind === 'fit') this.observeFit(buffer);
    this.composer.scheduleCompose();
  }

  onKey(handler: (key: Key) => unknown): () => void {
    if (!this.alive) return () => {};
    this.keyHandlers.add(handler);
    return () => { this.keyHandlers.delete(handler); };
  }

  onResize(handler: () => void): () => void {
    if (!this.alive) return () => {};
    this.resizeHandlers.add(handler);
    // A fit region settles during its root's first paint — before the root has
    // subscribed to onResize. Reconcile on subscribe: if the root's last layout
    // width is not the settled width, hand it a resize it has not heard yet.
    if (this.kind === 'fit') {
      const pending = this.resizePending || (this.buffer !== null && this.buffer.width !== this.fitWidth);
      if (pending) {
        this.resizePending = true;
        this.queueResize();
      }
    }
    return () => { this.resizeHandlers.delete(handler); };
  }

  origin(): { x: number; y: number } {
    return { x: this.rect.left, y: this.rect.top };
  }

  move(rect: Rect): void {
    if (!this.alive) return;
    const next = normalizeRect(rect);
    if (this.kind === 'fit') {
      // A fit region owns its size; move() only places it.
      this.rect = { ...this.rect, left: next.left, top: next.top };
      this.composer.scheduleCompose();
      return;
    }
    this.rect = next;
    this.announceSize();
    this.composer.scheduleCompose();
  }

  // Screen-global writes: one hop to the outer backend, in call order. They are
  // never written from inside draw() and are silent once the surface is gone.
  bell(): void {
    if (this.alive) this.outer.bell?.();
  }

  notify(title: string, body?: string): void {
    if (this.alive) this.outer.notify?.(title, body);
  }

  copy(text: string): boolean {
    if (!this.alive) return false;
    return this.outer.copy?.(text) ?? false;
  }

  printStatic(lines: string[]): void {
    if (this.alive) this.outer.printStatic?.(lines);
  }

  suspend(): void {
    if (this.alive) this.outer.suspend?.();
  }

  resume(): void {
    if (this.alive) this.outer.resume?.();
  }

  colorScheme(): TerminalColorScheme {
    return this.outer.colorScheme?.() ?? UNKNOWN_COLOR_SCHEME;
  }

  onColorScheme(handler: (scheme: TerminalColorScheme) => void): () => void {
    if (!this.alive) return () => {};
    const unsubscribe = this.outer.onColorScheme?.(handler);
    if (unsubscribe === undefined) return () => {};
    const stop = (): void => {
      if (!this.schemeUnsubs.delete(stop)) return;
      unsubscribe();
    };
    this.schemeUnsubs.add(stop);
    return stop;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.buffer = null;
    this.keyHandlers.clear();
    this.resizeHandlers.clear();
    for (const stop of [...this.schemeUnsubs]) stop();
    this.composer.detach(this);
  }

  /** Internal: the last frame the root painted, or null before its first draw. */
  lastDrawnBuffer(): Buffer | null {
    return this.buffer;
  }

  /** Internal: the region in screen coordinates — the layer's clip and origin. */
  regionRect(): Rect {
    return this.rect;
  }

  /** Internal: the outer terminal changed size; tell the root if ours did too. */
  notifyOuterResize(): void {
    if (!this.alive) return;
    if (this.kind === 'fit') {
      // Re-measure against the new available width; the draw that follows
      // settles the region at the content size again. The rect is clamped now
      // so a compose before that draw cannot paint past the new caps.
      this.fitPhase = 'normal';
      this.fitWidth = this.measureWidth();
      this.rect = {
        left: this.rect.left,
        top: this.rect.top,
        width: Math.min(this.rect.width, this.capWidth()),
        height: Math.min(this.rect.height, this.capHeight()),
      };
    }
    this.announceSize();
  }

  private get alive(): boolean {
    return !this.disposed && !this.composer.isDisposed();
  }

  // Fit sizing is a small state machine because a root's content is only
  // visible at the width it laid out at:
  //
  //   normal  — the root painted at the settled width; a wider measuring layout
  //             exists, so ask for it (growth is invisible at the tight width,
  //             and clipped content can end in a space — no edge test is safe);
  //   measure — the root now paints at the full available width, which reveals
  //             content wider than the settled region; settle the region at the
  //             measured content width;
  //   settle  — let the root re-lay out at the settled width, then go normal.
  //
  // Cost: every content-changing draw at a settled width costs two extra layout
  // passes (wide + back), even when the content did not actually grow. The
  // settle-confirmation draw is skipped, so an unchanged frame cannot loop.
  // A draw whose width does not match the phase's expected width belongs to a
  // resize still in flight: it only updates the composition.
  private observeFit(buffer: Buffer): void {
    if (this.fitPhase !== 'normal' && buffer.width !== this.fitExpectedWidth) return;

    if (this.fitPhase === 'measure') {
      this.fitPhase = 'normal';
      this.settleAt(Math.min(this.capWidth(), contentWidth(buffer)), buffer.height);
      return;
    }
    if (this.fitPhase === 'settle') {
      // The root now paints at the settled width; only the height can move.
      this.fitPhase = 'normal';
      this.rect = { ...this.rect, height: Math.min(this.capHeight(), buffer.height) };
      return;
    }

    const content = contentWidth(buffer);
    const measure = this.measureWidth();
    // A draw at the settled width is a content change, and clipped content can
    // hide its own growth (the visible right edge may be a space), so every
    // such draw re-measures at the wide layout before settling.
    if (measure > this.fitWidth && this.resizeHandlers.size > 0) {
      this.fitPhase = 'measure';
      this.fitExpectedWidth = measure;
      this.fitWidth = measure;
      this.announceFitWidth(measure);
      return;
    }
    this.settleAt(Math.min(this.capWidth(), content), buffer.height);
  }

  // Set the region to `width`; when the width the root lays out at changes,
  // hand it a resize and wait for the draw that produces the new height.
  private settleAt(width: number, bufferHeight: number): void {
    const changed = width !== this.fitWidth;
    this.fitWidth = width;
    this.rect = {
      left: this.rect.left,
      top: this.rect.top,
      width,
      height: Math.min(this.capHeight(), bufferHeight),
    };
    if (!changed) return;
    this.fitPhase = 'settle';
    this.fitExpectedWidth = width;
    this.announceFitWidth(width);
  }

  // `size()` for a fit surface is the width it lays out at and an unbounded
  // height; only a width change is a resize the root has to hear about.
  private announceFitWidth(width: number): void {
    if (width === this.notifiedWidth) return;
    this.notifiedWidth = width;
    this.resizePending = true;
    this.queueResize();
  }

  private queueResize(): void {
    if (this.resizeQueued) return;
    this.resizeQueued = true;
    queueMicrotask(() => {
      this.resizeQueued = false;
      if (!this.alive || !this.resizePending || this.resizeHandlers.size === 0) return;
      this.resizePending = false;
      for (const handler of [...this.resizeHandlers]) handler();
    });
  }

  // `onResize` fires only when a rect region's size actually changed — a rect
  // region keeps its size when the outer terminal does.
  private announceSize(): void {
    const { width, height } = this.size();
    if (width === this.notifiedWidth && height === this.notifiedHeight) return;
    this.notifiedWidth = width;
    this.notifiedHeight = height;
    for (const handler of [...this.resizeHandlers]) handler();
  }

  // The width a fit region measures at: the whole available width, so content
  // wider than a cap is still visible before the cap is applied.
  private measureWidth(): number {
    const width = this.outer.size().width;
    if (Number.isFinite(width)) return Math.max(0, Math.floor(width));
    return this.maxWidth !== undefined && Number.isFinite(this.maxWidth)
      ? Math.max(0, Math.floor(this.maxWidth))
      : 0;
  }

  // The widest the region may settle: `maxWidth` when given, else the outer
  // width — and never wider than the screen either way.
  private capWidth(): number {
    const outer = this.outer.size().width;
    const available = Number.isFinite(outer) ? Math.max(0, Math.floor(outer)) : Number.POSITIVE_INFINITY;
    const bounded = Math.min(this.maxWidth ?? available, available);
    return Number.isFinite(bounded) ? Math.max(0, Math.floor(bounded)) : 0;
  }

  // The tallest the region may settle; `Infinity` when the outer is unbounded.
  private capHeight(): number {
    const outer = this.outer.size().height;
    const available = Number.isFinite(outer) ? Math.max(0, Math.floor(outer)) : Number.POSITIVE_INFINITY;
    const bounded = Math.min(this.maxHeight ?? available, available);
    return Number.isFinite(bounded) ? Math.max(0, Math.floor(bounded)) : Number.POSITIVE_INFINITY;
  }
}

function normalizeRect(rect: Rect): Rect {
  // A non-finite value must never reach `new Buffer` (`Infinity` is what an
  // unbounded surface's size reports); negative sizes have no cells either.
  const position = (value: number): number => (Number.isFinite(value) ? Math.floor(value) : 0);
  const size = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);
  return {
    left: position(rect.left),
    top: position(rect.top),
    width: size(rect.width),
    height: size(rect.height),
  };
}

// How wide a root's content actually is: the last column of any row that holds
// a glyph or a style (a background, a link). Trailing unstyled blanks are the
// root's empty right margin, not content.
function contentWidth(buffer: Buffer): number {
  let width = 0;
  for (let y = 0; y < buffer.height; y++) {
    for (let x = buffer.width - 1; x >= width; x--) {
      const cell = buffer.get(x, y);
      if (cell.char !== ' ' || Object.keys(cell.style).length > 0) {
        width = x + 1;
        break;
      }
    }
  }
  return width;
}
