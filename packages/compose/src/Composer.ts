import { Buffer, type Backend, type Key } from '@flowtty/core';
import type { ComposerOptions, Rect, SurfaceSpec } from './types.js';

// One id per surface process-wide, so a log line naming an id stays unambiguous
// when several composers are alive.
let nextSurfaceId = 1;

/**
 * One render root's view of the screen: a `Backend` the existing `render()`
 * mounts on unchanged. A surface owns its region entirely (`fullScreen: true`);
 * screen-global writes go to the outer backend in call order.
 */
export interface Surface extends Backend {
  readonly id: number;
  /** Where the region's (0, 0) sits on the composed screen. */
  origin(): { x: number; y: number };
  /** Move a rect surface's region; the root re-lays out at the new size. */
  move(rect: Rect): void;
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
    if (spec.size.kind !== 'rect') {
      throw new Error('@flowtty/compose: fit regions are not implemented yet; only rect regions are supported');
    }
    const surface = new ComposerSurface(
      nextSurfaceId++,
      this,
      this.outer,
      normalizeRect(spec.size.rect),
    );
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
    const screen = new Buffer(width, height);
    // Base layer in creation order: a later region paints over an earlier one.
    for (const surface of this.surfaces) {
      const buffer = surface.lastDrawnBuffer();
      if (buffer === null) continue;
      blit(screen, buffer, surface.rect.left, surface.rect.top);
    }
    this.outer.draw(screen);
  }

  private screenSize(): { width: number; height: number } {
    const size = this.outer.size();
    let contentWidth = 0;
    let contentHeight = 0;
    for (const surface of this.surfaces) {
      contentWidth = Math.max(contentWidth, surface.rect.left + surface.rect.width);
      contentHeight = Math.max(contentHeight, surface.rect.top + surface.rect.height);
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
  /** Internal: placement on the composed screen, read by the composer. */
  rect: Rect;

  private readonly composer: ComposerImpl;
  private readonly outer: Backend;
  private buffer: Buffer | null = null;
  private disposed = false;
  private announcedWidth: number;
  private announcedHeight: number;
  private readonly keyHandlers = new Set<(key: Key) => unknown>();
  private readonly resizeHandlers = new Set<() => void>();

  constructor(id: number, composer: ComposerImpl, outer: Backend, rect: Rect) {
    this.id = id;
    this.composer = composer;
    this.outer = outer;
    this.rect = rect;
    this.announcedWidth = rect.width;
    this.announcedHeight = rect.height;
  }

  size(): { width: number; height: number } {
    return { width: this.rect.width, height: this.rect.height };
  }

  draw(buffer: Buffer): void {
    if (!this.alive) return;
    this.buffer = buffer;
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
    return () => { this.resizeHandlers.delete(handler); };
  }

  origin(): { x: number; y: number } {
    return { x: this.rect.left, y: this.rect.top };
  }

  move(rect: Rect): void {
    if (!this.alive) return;
    this.rect = normalizeRect(rect);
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

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.buffer = null;
    this.keyHandlers.clear();
    this.resizeHandlers.clear();
    this.composer.detach(this);
  }

  /** Internal: the last frame the root painted, or null before its first draw. */
  lastDrawnBuffer(): Buffer | null {
    return this.buffer;
  }

  /** Internal: the outer terminal changed size; tell the root if ours did too. */
  notifyOuterResize(): void {
    if (!this.alive) return;
    this.announceSize();
  }

  private get alive(): boolean {
    return !this.disposed && !this.composer.isDisposed();
  }

  // `onResize` fires only when the region's size actually changed — a rect
  // region keeps its size when the outer terminal does.
  private announceSize(): void {
    const { width, height } = this.size();
    if (width === this.announcedWidth && height === this.announcedHeight) return;
    this.announcedWidth = width;
    this.announcedHeight = height;
    for (const handler of [...this.resizeHandlers]) handler();
  }
}

function normalizeRect(rect: Rect): Rect {
  // A negative size has no cells; clamping keeps `size()` and the buffer safe.
  return {
    left: rect.left,
    top: rect.top,
    width: Math.max(0, rect.width),
    height: Math.max(0, rect.height),
  };
}

// Copy one surface buffer into the composed screen at (originX, originY). The
// screen edges are the only clip here; per-region clipping belongs to the pure
// composeBuffers pass that replaces this blit.
function blit(dest: Buffer, src: Buffer, originX: number, originY: number): void {
  const startX = Math.max(0, -originX);
  const startY = Math.max(0, -originY);
  const endX = Math.min(src.width, dest.width - originX);
  const endY = Math.min(src.height, dest.height - originY);
  for (let y = startY; y < endY; y++) {
    for (let x = startX; x < endX; x++) {
      const cell = src.get(x, y);
      if (cell.char === '') {
        // The continuation of a wide cluster whose lead is off-screen: leave a
        // blank rather than the layer below showing through half a glyph.
        if (x === startX) dest.set(originX + x, originY + y, ' ', cell.style);
        continue;
      }
      dest.set(originX + x, originY + y, cell.char, cell.style);
    }
  }
}
