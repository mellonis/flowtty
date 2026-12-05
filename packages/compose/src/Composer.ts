import {
  Buffer,
  UNKNOWN_COLOR_SCHEME,
  type Backend,
  type Key,
  type TerminalColorScheme,
} from '@flowtty/core';
import {
  applySelection,
  clampToRect,
  intersectRects,
  rectContains,
  selectionSegments,
  selectionText,
  type CapturedScopes,
  type PortalPaintSlot,
  type SelectionRange,
  type SelectionScope,
  type SelectionSegment,
} from '@flowtty/core/host';
import { composeBuffers, composeLayers, contentBounds, type BufferLayer, type ContentLayer } from './composeBuffers.js';
import { routePointer, type SurfaceKey } from './routing.js';
import type {
  ComposerCopyEvent,
  ComposerErrorInfo,
  ComposerOptions,
  Rect,
  RegionSize,
  SurfaceSpec,
} from './types.js';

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
  /**
   * The `PortalTarget` seam: a composed surface is a portal target (the
   * adapter types it so), one paint slot per tree that portals in. A released
   * slot is dead for good — a late `draw` is dropped.
   */
  attachLayer?(from: Backend): PortalPaintSlot;
  /**
   * Move a rect surface's region; the root re-lays out at the new size.
   *
   * An overlay ignores `move()`: its geometry is the spec it was opened with
   * (`close()` it and open another to place it elsewhere). A base `fit`
   * surface uses it to place the region without changing its size.
   */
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
  /**
   * Whether a key would reach this surface's tree right now — the active
   * claim's surface while a claim is up, else the focused entry's. The same
   * answer keyboard delivery uses, so it cannot drift from routing.
   */
  isFocused(): boolean;
  /** Called after `isFocused()` flips; the surface that lost the keyboard
   *  hears first, then the one that gained it. */
  onFocusChange(handler: () => void): () => void;
}

/** What `Composer.overlay()` is given. */
export interface OverlaySpec {
  /** The surface whose entry the new overlay is inserted above. */
  opener: Surface;
  /** Claim the keyboard: every entry strictly below becomes inert. */
  claim?: boolean;
  /** Dim the screen below the overlay (the modal backdrop). */
  scrim?: boolean;
  /** An overlay's geometry; `fit` is the usual shape for popups and toasts. */
  size: RegionSize;
}

/** An overlay surface: painting, plus a way to take it off the stack. */
export interface OverlayHandle extends Surface {
  /** Remove the overlay's entry, re-compose once, and release its claim. */
  close(): void;
}

/** The composing layer over an outer `Backend`. */
export interface Composer {
  /** Add a base-layer region and return the surface a root renders into. */
  surface(spec: SurfaceSpec): Surface;
  /**
   * Add an overlay above the opener's entry and return the surface a root
   * renders into. Lineage, not later-wins: an overlay opened from a base
   * region enters above the whole base band, and one opened from another
   * overlay enters just above that overlay — never over anything already
   * above its opener.
   *
   * Never auto-focuses: an unclaimed overlay hears keys only after `focus()`;
   * a claimed one hears them regardless, because its claim owns the keyboard.
   */
  overlay(spec: OverlaySpec): OverlayHandle;
  /**
   * The surface keyboard focus currently belongs to — the INPUT TARGET of the
   * focused entry, so portaled content names the tree that owns it. `null`
   * when the composer has no surfaces (before the first `surface()`, or after
   * `dispose()`): there is nothing to focus and the tab ring has no candidate.
   */
  readonly focused: Surface | null;
  /** Give keyboard focus to a surface this composer owns (by entry; the
   *  getter resolves it to the entry's input target). */
  focus(surface: Surface): void;
  /** Detach every surface and stop composing. The outer backend is left alone. */
  dispose(): void;
}

/**
 * One position in the global stack. The list of these is the ONE ordering:
 * paint order and input routing both read it, and a claim/inert decision is
 * derived from it, never stored beside it.
 */
interface Entry {
  readonly surface: ComposerSurface;
  /**
   * The surface whose tree owns this entry's content and hears its input. A
   * base entry is its own target. An overlay resolves per delivery: a render
   * root ATTACHED to its surface (`Backend.attachRenderer` — and only that;
   * public subscriptions of `onResize` and friends flip nothing) owns its
   * content, and hears the input on its own surface even where it has no
   * subscribers — nothing falls through to anything below. Without an
   * attached renderer the content is the opener's tree (a portaled overlay,
   * or one not yet rendered into), so input follows ownership up the opener
   * chain (the T6 ruling: pixels move, ownership does not; pre-attach routes
   * to the opener). Reading it live is what "the tree that hears its input"
   * means; it is never a stale snapshot.
   */
  readonly inputTarget: ComposerSurface;
  /** The entry this overlay was opened from; null for a base region. */
  readonly opener: Entry | null;
  /** Base regions sit in a band below every overlay; overlays have an opener. */
  readonly overlay: boolean;
  /** Claims are a property of an entry; the topmost claimed one is active.
   *  The break-glass chord clears it, which is the whole of "release". */
  claim: boolean;
  /** Dim the cells below this entry before painting it. */
  readonly scrim: boolean;
  /** The region's live geometry — the one rect composition clips to and
   *  routing maps through, never a snapshot. */
  region(): Rect;
  /** Whether the surface has painted — the hit set is the paint set (the
   *  routing walk skips an entry that has not drawn a frame). */
  painted(): boolean;
}

// An empty buffer for scrim layers: the dim is their whole effect, and their
// clip (not their buffer) says how far it reaches. `Buffer(0, 0)` blits nothing.
const EMPTY_SCRIM_BUFFER = new Buffer(0, 0);

// The key of a surface's base layer: the frame its own render root draws. It
// always composes at the bottom, whatever the draw order says.
const BASE_LAYER: object = {};

// The leave key the composer synthesizes: the same key a backend sends when
// the pointer leaves the window ('mouseleave', no coordinates). Hover lives in
// each tree's own mouse controller, so the only channel to end it is the
// tree's key stream — bookkeeping, not an app interaction.
const POINTER_LEAVE: Key = { name: 'mouseleave', sequence: '', ctrl: false, meta: false, shift: false };

// What the pointer hand-off needs of a tree: its key stream — what every
// composed surface answers. A layer's painter is typed to that same seam and
// no wider: `deliverKey` / `origin` are read live where the seam's `Backend`
// cannot promise them, never assumed.
type KeyStream = Pick<ComposerSurface, 'deliverKey' | 'origin'>;
type Painter = Backend & Partial<KeyStream>;
type PointerHolder = Backend & KeyStream;

// A painter that is a composed tree's own surface answers the pointer in its
// key stream; any other backend through the seam cannot, and is left alone.
function isKeyStream(from: Painter): from is PointerHolder {
  return from.deliverKey !== undefined && from.origin !== undefined;
}

/** One paint layer of a surface: a frame and the tree (`from`) that drew it —
 *  the base layer's is undefined (the surface's own root). Its inked bound is
 *  computed on first read and cached per frame — only the layering path ever
 *  asks, so a single painter never pays the frame scan. */
interface SurfaceLayer {
  frame: Buffer;
  from?: Painter;
  bounds?: Rect | null;
}

interface ResolvedOptions {
  breakGlass: boolean;
  breakGlassMs: number;
  onCopy: ((event: ComposerCopyEvent) => void) | undefined;
  onError: ((info: ComposerErrorInfo) => void) | undefined;
}

/** Wrap an outer `Backend` and compose the regions its surfaces paint into. */
export function createComposer(outer: Backend, options: ComposerOptions = {}): Composer {
  return new ComposerImpl(outer, {
    breakGlass: options.breakGlass ?? true,
    breakGlassMs: options.breakGlassMs ?? 400,
    onCopy: options.onCopy,
    onError: options.onError,
  });
}

class ComposerImpl implements Composer {
  readonly outer: Backend;
  /** Resolved for the routing layer that adds claims and the break-glass chord. */
  readonly options: ResolvedOptions;
  /**
   * The ONE ordered stack. Bottom-to-top: the base band first, then overlays.
   * Composition walks it for paint order; the claim gate below walks it for
   * routing. Nothing else keeps an ordering.
   */
  private readonly entries: Entry[] = [];
  /**
   * The focused entry, not a surface: focus follows ownership, so the surface
   * it names is resolved through `inputTarget` on every read (a portaled
   * entry's content belongs to its opener's tree). One focus source, and the
   * ring walks the same `entries` list everything else reads.
   */
  private focusedEntry: Entry | null = null;
  /** The last surface the focus notification told about; null before the first. */
  private lastKeyboardTarget: ComposerSurface | null = null;
  private disposed = false;
  private compositionQueued = false;
  private unsubResize: (() => void) | undefined;
  /** True while the outer backend has a listener installed for this composer. */
  private keySourceAttached = false;
  private outerKeyUnsub: (() => void) | undefined;
  /**
   * The break-glass state: the chord a claim last consumed and when. Kept as a
   * timestamp rather than a timer — the same window with nothing to clean up on
   * dispose, and a different chord or a topology change simply replaces it.
   */
  private lastConsumedChord: { signature: string; at: number } | null = null;
  /** The surface the pointer was last routed to, for a coordinate-less mouseleave. */
  private lastPointerTarget: PointerHolder | null = null;
  /**
   * Selection geometry each surface reported after paint, in that surface's
   * own frame coordinates. The composer owns the one selection over the
   * composed screen; these are its scopes, translated by the region origin.
   */
  private readonly capturedScopes = new Map<ComposerSurface, CapturedScopes>();
  /** Captures made since the last compose; a tick's paints are merged there. */
  private readonly pendingScopes = new Map<ComposerSurface, CapturedScopes[]>();
  /** The last composed frame WITHOUT the selection highlight — what a copy reads. */
  private lastComposed: Buffer | null = null;
  /** The live selection over the composed screen, or null when nothing is selected. */
  private selectionRange: SelectionRange | null = null;
  /** Its cell runs, cached for the highlight and the content check. */
  private highlight: readonly SelectionSegment[] = [];
  /** The characters the selection covered when last computed, compared against
   *  each new frame — a repaint that changes them drops the selection, exactly
   *  as the single-root `SelectionController.observe` does. */
  private selectionSnapshot = '';
  private selectionFrameSize: { width: number; height: number } | null = null;
  /** True between a left press and its release: only then does a drag extend. */
  private selecting = false;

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
    const entry: Entry = {
      surface,
      inputTarget: surface,
      opener: null,
      overlay: false,
      claim: false,
      scrim: false,
      region: () => surface.regionRect(),
      painted: () => surface.lastDrawnBuffer() !== null,
    };
    // Base regions form one band at the bottom: a newer base region joins at
    // the band's top, so it still paints over earlier base regions.
    this.entries.splice(this.baseBandEnd(), 0, entry);
    if (this.focusedEntry === null) this.setFocusedEntry(entry);
    return surface;
  }

  overlay(spec: OverlaySpec): OverlayHandle {
    this.assertUsable('overlay()');
    const openerIndex = this.entries.findIndex((entry) => entry.surface === spec.opener);
    if (openerIndex === -1) {
      throw new Error('@flowtty/compose: overlay() got an opener this composer does not own');
    }
    const opener = this.entries[openerIndex]!;
    const surface = new OverlaySurface(nextSurfaceId++, this, this.outer, spec.size);
    // Lineage insertion: opened from an overlay, the child lands just above it;
    // opened from the base band, it lands above the whole band (regions are
    // always under overlays). Sitting at a fixed slot above the opener means a
    // sibling opened later lands below an earlier one — which is how a host's
    // pending prompt keeps the top against a plugin overlay opened afterwards.
    const at = opener.overlay ? openerIndex + 1 : this.baseBandEnd();
    // Opening an overlay never moves focus (see Composer.overlay): a claim
    // hears every key regardless; an unclaimed overlay is reachable only
    // through focus() or the tab ring.
    this.entries.splice(at, 0, {
      surface,
      // Content ownership decides the input target (see Entry.inputTarget):
      // an attached renderer makes this surface the owner; without one the
      // content is the opener's tree, and the opener chain leads to it.
      get inputTarget(): ComposerSurface {
        return surface.hasAttachedRenderer() ? surface : opener.inputTarget;
      },
      opener,
      overlay: true,
      claim: spec.claim === true,
      scrim: spec.scrim === true,
      region: () => surface.regionRect(),
      painted: () => surface.lastDrawnBuffer() !== null,
    });
    // A new claim is a new chord context; never pair a press from before it.
    this.lastConsumedChord = null;
    // A claim can change the keyboard answer the moment it opens — though an
    // entry whose content is still portaled into its opener's tree names the
    // opener, so this is often a no-op until a root of its own attaches.
    this.updateKeyboardFocus();
    return surface;
  }

  get focused(): Surface | null {
    return this.focusedEntry?.inputTarget ?? null;
  }

  /**
   * Internal: the surface a key would be delivered to right now — the active
   * claim's input target while a claim is up, else the focused entry's. The
   * focus signal and keyboard delivery read this one answer, so what a surface
   * reports can never drift from where the composer sends keys.
   */
  keyboardTarget(): ComposerSurface | null {
    const claimIndex = this.activeClaimIndex();
    if (claimIndex !== -1) return this.entries[claimIndex]!.inputTarget;
    return this.focusedEntry?.inputTarget ?? null;
  }

  /** Internal: the keyboard target changed; the surface that lost it hears
   *  first, then the one that gained it. A no-change move fires nothing. Public
   *  in the class because a surface's own state (its renderer attaching) moves
   *  the answer too. */
  updateKeyboardFocus(): void {
    // The same change governs the pointer axis: a claim can put the pointer's
    // hover holder strictly below its floor — inert — where the leave the
    // pointer owes it would be withheld like any other key.
    this.reconcilePointerHover();
    const next = this.keyboardTarget();
    if (next === this.lastKeyboardTarget) return;
    const previous = this.lastKeyboardTarget;
    this.lastKeyboardTarget = next;
    // A subscriber's throw must not stop the other surface from hearing — the
    // same containment every composer callback gets (runCallback routes it to
    // `onError` as `source: 'callback'`, or the console without one).
    if (previous !== null) this.runCallback(() => previous.notifyFocusChange());
    if (next !== null) this.runCallback(() => next.notifyFocusChange());
  }

  /** Internal: the focused entry moved. The keyboard target only changes when
   *  the input target behind it does (a portaled overlay shares its opener's). */
  private setFocusedEntry(entry: Entry | null): void {
    this.focusedEntry = entry;
    this.updateKeyboardFocus();
  }

  /**
   * The claim activation carve-out on the pointer axis. A claim activation can
   * leave the pointer's hover holder inert: no key is ever delivered there
   * again, so the `mouseleave` the pointer owes it could never arrive. The
   * composer pays that one bookkeeping event itself, at the moment it happens
   * — a hover may not outlive its tree's reachability. This is the only
   * bookkeeping that crosses the inert line; app keys never do.
   */
  private reconcilePointerHover(): void {
    const target = this.lastPointerTarget;
    if (target === null || this.pointerHears(target)) return;
    this.lastPointerTarget = null;
    target.deliverKey(POINTER_LEAVE);
  }

  /**
   * Pay the pointer's hover hand-off: one tree holds the pointer at a time, as
   * a browser's hover lives on one element. A pointer key routed to a tree
   * other than the holder — or to nobody — is the holder's leave first, its
   * `mouseleave` before anything reaches the new one.
   */
  private handOffPointerHover(holder: PointerHolder | null): void {
    const previous = this.lastPointerTarget;
    if (previous === holder) return;
    this.lastPointerTarget = holder;
    if (previous !== null && this.pointerHears(previous)) previous.deliverKey(POINTER_LEAVE);
  }

  /** Whether pointer delivery can reach this surface right now: it owns or
   *  hears an entry at or above the active claim. Everything strictly below a
   *  claim is inert by withheld delivery. */
  private pointerHears(target: PointerHolder): boolean {
    const claimIndex = this.activeClaimIndex();
    const floor = claimIndex === -1 ? 0 : claimIndex;
    for (let i = floor; i < this.entries.length; i++) {
      const entry = this.entries[i]!;
      if (entry.inputTarget === target || entry.surface === target) return true;
    }
    return false;
  }

  focus(surface: Surface): void {
    this.assertUsable('focus()');
    const entry = this.entries.find((candidate) => candidate.surface === surface);
    if (entry === undefined) {
      throw new Error('@flowtty/compose: focus() got a surface this composer does not own');
    }
    // Store the entry, resolve the surface on read: an entry whose content is
    // portaled into its opener's tree focuses that tree, never a surface no
    // input can reach.
    this.setFocusedEntry(entry);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.lastConsumedChord = null;
    this.lastPointerTarget = null;
    this.unsubResize?.();
    this.unsubResize = undefined;
    this.outerKeyUnsub?.();
    this.outerKeyUnsub = undefined;
    this.keySourceAttached = false;
    // Mark every mounted surface dead so its writes go quiet; roots that later
    // unmount call surface.dispose() again, which is a no-op by then.
    for (const entry of [...this.entries]) entry.surface.dispose();
    this.entries.length = 0;
    this.focusedEntry = null;
    // Every surface is going quiet in the same breath: a focus notification
    // would tell roots that are being torn down, so there is none.
    this.lastKeyboardTarget = null;
    this.capturedScopes.clear();
    this.pendingScopes.clear();
    this.clearSelectionState();
    this.lastComposed = null;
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

  /** Internal: a surface left the stack; its region is no longer painted. */
  detach(surface: ComposerSurface): void {
    const index = this.entries.findIndex((entry) => entry.surface === surface);
    if (index === -1) return;
    const entry = this.entries[index]!;
    // Focus follows what was focused. A closing overlay hands focus back to
    // the tree that opened it (the opener's INPUT TARGET is resolved by the
    // getter); a base region's root going away leaves the entry nearest the
    // vacated slot. An entry whose input target was this surface dies too:
    // its content lived in that tree.
    const focused = this.focusedEntry;
    const focusedDied = focused !== null && (focused === entry || focused.inputTarget === surface);
    this.entries.splice(index, 1);
    if (focusedDied || (focused !== null && !this.entries.includes(focused))) {
      this.setFocusedEntry(this.focusAfterRemoval(index, entry.opener));
    }
    // A removed claim changes the keyboard target with no focus move: the
    // surface below starts hearing keys again.
    this.updateKeyboardFocus();
    if (this.lastPointerTarget === surface) this.lastPointerTarget = null;
    // The surface no longer paints, so its selection geometry goes with it; a
    // later capture from a portal into it cannot resurrect a stale scope.
    this.capturedScopes.delete(surface);
    this.pendingScopes.delete(surface);
    // A removed entry's claim is gone with it: the topmost claim still in the
    // list becomes active on the next key, no separate hand-over to forget.
    // The chord context changes with the topology too.
    this.lastConsumedChord = null;
    this.updateKeySubscription();
    this.scheduleCompose();
  }

  /**
   * Internal: a surface handed in the selection geometry its last paint drew
   * (`Backend.captureScopes`). Held until the next compose, which commits one
   * merged set per surface — a surface that receives both its own frame and a
   * portal's frame in one tick (an overlay with its own root) keeps both.
   */
  recordScopes(surface: ComposerSurface, captured: CapturedScopes): void {
    if (this.disposed) return;
    const pending = this.pendingScopes.get(surface);
    if (pending === undefined) this.pendingScopes.set(surface, [captured]);
    else pending.push(captured);
  }

  /**
   * Internal: where focus goes when its entry (or its input target's surface)
   * was removed. The opener is preferred — a closing overlay returns focus to
   * the tree that opened it — but only while the opener still resolves to a
   * LIVE surface. Disposing a base region is public API and can leave an
   * overlay it opened behind as an orphan (its opener entry is gone); an entry
   * whose input target is no surface in the stack must never receive focus,
   * because `focused` would then name the disposed surface. Failing the opener,
   * the nearest remaining live entry from the vacated slot upward wins; with
   * none, there is nothing to focus.
   */
  private focusAfterRemoval(index: number, opener: Entry | null): Entry | null {
    const live = new Set(this.entries.map((entry) => entry.surface));
    const usable = (entry: Entry): boolean => live.has(entry.inputTarget);
    if (opener !== null && this.entries.includes(opener) && usable(opener)) return opener;
    for (let offset = 0; offset < this.entries.length; offset++) {
      const candidate = this.entries[Math.min(index + offset, this.entries.length - 1)];
      if (candidate !== undefined && usable(candidate)) return candidate;
    }
    return null;
  }

  /** Internal: whether the whole composing layer has been disposed. */
  isDisposed(): boolean {
    return this.disposed;
  }

  /**
   * Internal: a surface gained or lost its last key subscriber. The outer key
   * listener is attached lazily, as `render()` does per root, so composed mode
   * does not claim raw mode when no root wants input.
   */
  surfaceKeyHandlersChanged(): void {
    this.updateKeySubscription();
  }

  private updateKeySubscription(): void {
    if (this.disposed) return;
    const wanted = this.entries.some((entry) => entry.surface.hasKeyHandlers());
    if (wanted && !this.keySourceAttached) {
      const unsubscribe = this.outer.onKey?.((key) => this.handleKey(key));
      if (unsubscribe !== undefined) {
        this.keySourceAttached = true;
        this.outerKeyUnsub = unsubscribe;
      }
    } else if (!wanted && this.keySourceAttached) {
      this.keySourceAttached = false;
      this.outerKeyUnsub?.();
      this.outerKeyUnsub = undefined;
    }
  }

  /**
   * The one outer key handler: the two axes stay apart. A keyboard key goes to
   * the topmost claim (else the focused surface), and its consumption — and
   * only a strict `true` — is returned to the backend so its own Ctrl+C /
   * Ctrl+Z default fires exactly when nobody took the key. A pointer key goes
   * to whatever region is under the pointer, never to the keyboard target.
   */
  private handleKey(key: Key): boolean {
    if (this.disposed) return false;
    // The composer owns selection over the composed screen: a drag is resolved
    // here, before the key is routed to a surface. It never consumes the key —
    // clicks and hover still reach the tree under the pointer, exactly as a
    // single-root `render()` lets its selection and mouse controllers coexist.
    this.handleSelectionKey(key);
    if (key.name === 'mouseleave') {
      // No coordinates to route by: clear the hover of whoever held the
      // pointer. A leave is bookkeeping, not an app interaction — but a region
      // a claim made inert still hears nothing, hover included (its leave was
      // paid at the activation; see `reconcilePointerHover`).
      const target = this.lastPointerTarget;
      this.lastPointerTarget = null;
      if (target === null || !this.pointerHears(target)) return false;
      return target.deliverKey(key);
    }
    if (key.x !== undefined && key.y !== undefined) return this.deliverPointer(key);
    return this.deliverKeyboard(key);
  }

  // ── Selection over the composed screen ─────────────────────────────────────
  // One engine over the buffer `composeBuffers` produced: the same pure
  // selection functions a single-root controller uses, with the scopes lifted
  // across buffers. The entry order IS paint order, so a scope from a surface
  // painted later wins a press it contains, and its opted-out cells are the
  // ones that cover a scope beneath it.

  private handleSelectionKey(key: Key): void {
    switch (key.name) {
      case 'mousedown': this.selectionPress(key); return;
      case 'mousedrag': this.selectionExtend(key); return;
      case 'mouseup': this.selectionRelease(); return;
      // Mouse bookkeeping and wheels leave a selection alone, as in the
      // single-root controller: content that scrolls under it is caught by the
      // per-frame character check instead.
      case 'wheelup': case 'wheeldown': case 'mousemove': case 'mouseleave': return;
      default: this.dropSelection(); return;
    }
  }

  private selectionPress(key: Key): void {
    const had = this.selectionRange !== null;
    // A new press always starts from nothing.
    this.clearSelectionState();
    if (key.button !== undefined && key.button !== 'left') {
      if (had) this.scheduleCompose();
      return;
    }
    if (key.x === undefined || key.y === undefined) {
      if (had) this.scheduleCompose();
      return;
    }
    // A claim's floor holds on the selection axis too: a press on its backdrop
    // territory is the claim's event, never the start of a screen selection.
    if (!this.selectionAllowedAt(key.x, key.y)) {
      if (had) this.scheduleCompose();
      return;
    }
    const scope = this.selectionScopeFor(key.x, key.y);
    // The press may have landed on the scope's own border or padding; the
    // anchor belongs inside its content rect either way.
    const anchor = this.snapToLead({ x: key.x, y: key.y }, scope.clip);
    this.selectionRange = { anchor, head: anchor, clip: scope.clip, excluded: scope.excluded };
    this.selecting = true;
    // A fresh press shows no highlight until the drag extends it, exactly as
    // the single-root controller does. A previous highlight still needs a frame
    // without it.
    if (had) this.scheduleCompose();
  }

  private selectionExtend(key: Key): void {
    const range = this.selectionRange;
    if (!this.selecting || range === null) return;
    if (key.x === undefined || key.y === undefined) return;
    // The same floor on the way: moving onto backdrop territory does not
    // extend the selection (it stays where the last live cell was).
    if (!this.selectionAllowedAt(key.x, key.y)) return;
    const head = this.snapToLead({ x: key.x, y: key.y }, range.clip);
    if (head.x === range.head.x && head.y === range.head.y) return;
    this.selectionRange = { ...range, head };
    this.recomputeSelection();
    this.scheduleCompose();
  }

  private selectionRelease(): void {
    if (!this.selecting) return;
    this.selecting = false;
    const range = this.selectionRange;
    if (range === null) return;
    // A press and a release on the same cell is a click: no selection, no copy.
    if (range.head.x === range.anchor.x && range.head.y === range.anchor.y) {
      this.dropSelection();
      return;
    }
    const buffer = this.lastComposed;
    if (buffer === null) return;
    const text = selectionText(buffer, range);
    if (text === '') return;
    // One write per screen, after the frame is on screen — the same rule the
    // single-root copy path follows (docs/app.md, the clipboard). The event
    // fires either way: `delivered: false` is the app's cue to run its own
    // clipboard tool, exactly as the single-root `onCopy` documents.
    const delivered = this.outer.copy?.(text) ?? false;
    this.runCallback(() => this.options.onCopy?.({ text, delivered, source: 'selection' }));
  }

  /**
   * Run an app callback the way `render()` does: its throw cannot escape the
   * key path. A `mouseup` resolves a drag, so an `onCopy` that shells out to
   * `pbcopy` and gets ENOENT would otherwise swallow the rest of that key —
   * the surfaces under the pointer would never hear it. Routed through
   * `onError` as `source: 'callback'`; without one, reported to the console.
   */
  private runCallback(fn: () => void): void {
    try {
      fn();
    } catch (error) {
      if (this.options.onError === undefined) {
        // The composer owns no render root to dispose: the app's own error
        // handling stays in charge, so reporting is all this layer can do.
        console.error(error);
        return;
      }
      try {
        this.options.onError({ error, source: 'callback' });
      } catch {
        // An onError that throws cannot break the key path either.
      }
    }
  }

  // Drop a selection and the highlight that shows it.
  private dropSelection(): void {
    if (this.selectionRange === null && this.highlight.length === 0) return;
    this.clearSelectionState();
    this.scheduleCompose();
  }

  private clearSelectionState(): void {
    this.selectionRange = null;
    this.highlight = [];
    this.selectionSnapshot = '';
    this.selectionFrameSize = null;
    this.selecting = false;
  }

  // Cache the highlight and the characters under it. The snapshot is compared
  // against each new composed frame, so a repaint that changes the selected
  // cells drops the selection rather than letting it sit over new text.
  private recomputeSelection(): void {
    const range = this.selectionRange;
    this.highlight = range === null ? [] : selectionSegments(range);
    const buffer = this.lastComposed;
    this.selectionSnapshot = buffer === null ? '' : selectedChars(buffer, this.highlight);
    this.selectionFrameSize = buffer === null ? null : { width: buffer.width, height: buffer.height };
  }

  private snapToLead(point: { x: number; y: number }, clip: Rect): { x: number; y: number } {
    const clamped = clampToRect(point, clip);
    const buffer = this.lastComposed;
    if (buffer === null) return clamped;
    const x = leadAt(buffer, clamped.x, clamped.y);
    return x === clamped.x ? clamped : { x, y: clamped.y };
  }

  /**
   * Whether the selection axis is live at a screen cell. With no claim it
   * always is — the composed screen is one text surface. With a claim active,
   * only its own regions are; everything else is the claim's backdrop
   * territory, and modality means a drag there cannot select what the claim
   * covers. This is the pointer-routing rule applied to the selection axis.
   */
  private selectionAllowedAt(x: number, y: number): boolean {
    if (this.activeClaimIndex() === -1) return true;
    return routePointer(this.entries, this.screenSize(), x, y).kind === 'region';
  }

  /**
   * The scope a press at screen cell (x, y) selects within. A scope is found
   * by the same rule the single-root controller uses — the nearest scope
   * containing the press — lifted so entries painted later win, and their
   * `selectable={false}` cells are the ones excluded from a scope beneath them.
   * Outside every scope the whole composed screen is the scope, with every
   * opted-out region taken out of it.
   */
  private selectionScopeFor(x: number, y: number): SelectionScope {
    for (let index = this.entries.length - 1; index >= 0; index--) {
      const entry = this.entries[index]!;
      const region = entry.region();
      // Only a surface that actually painted the cell can own what is there.
      // An overlay opened but not rendered yet paints nothing (compose skips
      // its null buffer), so it must not hide a scope beneath it.
      if (entry.surface.lastDrawnBuffer() === null || !rectContains(region, x, y)) continue;
      // This is the topmost surface at the press. Its scopes decide; a scope
      // of a surface painted before it is behind its opaque cells ("a dialog
      // over a pane covers the pane for both paint and copy"). Scopes are in
      // paint order, so the last one containing the press is the nearest.
      const captured = this.capturedScopes.get(entry.surface);
      if (captured !== undefined) {
        const at = entry.surface.origin();
        for (let i = captured.scopes.length - 1; i >= 0; i--) {
          const scope = captured.scopes[i]!;
          const clip = intersectRects(translateRect(scope.clip, at), region);
          // The press resolves on the scope's BOX (padding and border included),
          // as the single root's ancestor path does — the cells selected are the
          // content rect's either way (`clip`).
          const hit = intersectRects(translateRect(scope.rect ?? scope.clip, at), region);
          if (clip.width <= 0 || clip.height <= 0 || !rectContains(hit, x, y)) continue;
          return {
            clip,
            excluded: [
              ...scope.excluded.map((rect) => translateRect(rect, at)),
              // "A region painted before the scope is behind it": only later
              // surfaces' opted-out cells cover this scope.
              ...this.unselectableAfter(index),
            ],
          };
        }
      }
      // On a painted surface that has no scope under the press: unscoped.
      return this.unscopedSelection();
    }
    return this.unscopedSelection();
  }

  // The whole composed screen, with every opted-out region taken out of it.
  private unscopedSelection(): SelectionScope {
    const size = this.lastComposed ?? this.screenSize();
    return {
      clip: { left: 0, top: 0, width: size.width, height: size.height },
      excluded: this.unselectableAfter(-1),
    };
  }

  // Every opted-out rect of the surfaces painted after `index` (all of them
  // for the unscoped case, -1), translated onto the composed screen and clipped
  // to the region that actually painted it.
  private unselectableAfter(index: number): Rect[] {
    const out: Rect[] = [];
    for (let i = index + 1; i < this.entries.length; i++) {
      const entry = this.entries[i]!;
      const captured = this.capturedScopes.get(entry.surface);
      if (captured === undefined) continue;
      const at = entry.surface.origin();
      const region = entry.region();
      for (const rect of captured.unselectable) {
        const clipped = intersectRects(translateRect(rect, at), region);
        if (clipped.width > 0 && clipped.height > 0) out.push(clipped);
      }
    }
    return out;
  }

  /**
   * Pointer routing reads the pointer's position, not the keyboard claim. The
   * result names the entry's input target; the click is mapped into that
   * surface's local coordinates. A wheel may never become a backdrop event:
   * inert territory drops it outright, while a click there is the claim's
   * backdrop (the app decides whether it dismisses).
   */
  private deliverPointer(key: Key): boolean {
    const result = routePointer(this.entries, this.screenSize(), key.x!, key.y!);
    if (result.kind === 'drop' || result.surface === null) {
      // Over nobody's cells: a motion here leaves whatever tree held the
      // pointer. A press or wheel that lands nowhere is not motion — the web
      // moves hover only when the pointer does.
      if (key.name === 'mousemove') this.handOffPointerHover(null);
      return false;
    }
    const target = result.surface;
    // Pixels decide: a click on a portal layer's own cells belongs to the tree
    // whose frame drew them — that tree's own mouse controller resolves its
    // boxes there, in its own frame's coordinates. The layers of a region
    // live on the ENTRY's own surface (`result.paint`) — the surface the
    // pixels are painted into — which differs from the input target once
    // content is portaled (an overlay whose input target is its opener's
    // tree): a region's paint stack is its own, never its input target's. A
    // backdrop event belongs to the claim as before, and cells no layer owns
    // reach the surface's root as before.
    let receiver: ComposerSurface | PointerHolder = target;
    if (result.kind !== 'backdrop' && result.paint !== null) {
      const layer = result.paint.surface.portalLayerAt(result.paint.local.x, result.paint.local.y);
      const from = layer?.from;
      if (from !== undefined && from !== target && isKeyStream(from)) receiver = from;
    }
    // A motion whose owner differs from the tree that held the pointer pays
    // that tree its leave first — one hover owner at a time.
    if (key.name === 'mousemove') this.handOffPointerHover(receiver);
    if (result.kind === 'backdrop' && isWheel(key)) return false;
    if (receiver !== target) {
      // Delegated to the owner tree: the key in that tree's frame coordinates
      // (screen minus its origin), which is where its mouse walk reads them.
      const origin = receiver.origin();
      const owned: SurfaceKey = { ...key, x: key.x! - origin.x, y: key.y! - origin.y };
      return receiver.deliverKey(owned);
    }
    const local: SurfaceKey = result.kind === 'backdrop'
      ? { ...key, x: result.local.x, y: result.local.y, backdrop: true }
      : { ...key, x: result.local.x, y: result.local.y };
    return receiver.deliverKey(local);
  }

  /**
   * Keyboard delivery: the topmost claim owns the keyboard, else the focused
   * surface. Everything strictly below a claim hears nothing — inert by
   * withheld delivery, never by a flag on the tree.
   */
  private deliverKeyboard(key: Key): boolean {
    const claimIndex = this.activeClaimIndex();
    if (claimIndex === -1) {
      // No claim, no trap to escape: the break-glass state is meaningless.
      this.lastConsumedChord = null;
      const target = this.keyboardTarget();
      if (target === null) {
        // Focus can be left with no live owner (a removal whose only
        // candidates were orphans). Tab is still the ring's: it enters at the
        // edge the direction comes from, so a null focus is recoverable and
        // never a place the keyboard order is stuck.
        return key.name === 'tab' && this.advanceFocus(key.shift === true ? -1 : 1);
      }
      if (target.deliverKey(key)) return true;
      // A Tab no subscriber took is the ring's: the focused tree left it at
      // its edge (a non-looping FocusGroup), so focus moves to the next
      // non-inert entry over the one `entries` list. Nothing else rotates it.
      if (key.name === 'tab') return this.advanceFocus(key.shift === true ? -1 : 1);
      return false;
    }
    const entry = this.entries[claimIndex]!;
    const consumed = entry.inputTarget.deliverKey(key);
    if (!consumed) {
      // A press the claim let through breaks the double-press sequence. A Tab
      // stays inside the claim's entry: everything below is inert, so there is
      // no next candidate to walk to.
      this.lastConsumedChord = null;
      if (key.name === 'tab') this.advanceFocus(key.shift === true ? -1 : 1);
      return false;
    }
    // Only a control chord arms the break-glass: a typed character double
    // cannot release a modal's claim just because the user types fast. Any
    // other consumed key breaks the sequence — the window is one uninterrupted
    // pair, not any two chord presses 400 ms apart with typing between them.
    if (!this.options.breakGlass || !isChord(key)) {
      this.lastConsumedChord = null;
      return true;
    }

    // Break-glass: the SAME chord consumed twice inside the window releases
    // the claim — close nothing, just stop claiming, so everything below stops
    // being inert and the next unconsumed Ctrl+C reaches the backend default.
    // The second press is still delivered (the claim "consumed" it); what the
    // composer swallows is the backend's action for it.
    const signature = chordSignature(key);
    const now = Date.now();
    const previous = this.lastConsumedChord;
    if (previous !== null && previous.signature === signature && now - previous.at <= this.options.breakGlassMs) {
      entry.claim = false;
      this.lastConsumedChord = null;
      // Releasing the claim is only half the escape if the app had focused
      // the trapper: keyboard would still land on it with no claim left to
      // gate. Focus reveals what the claim was covering — the topmost entry
      // below. Its input target is what `focused` resolves to, so portaled
      // content hands keyboard back to the tree that owns it. With nothing
      // below (unreachable through the public API: an overlay always sits
      // above at least one base region), focus stays put.
      const below = this.entries[claimIndex - 1];
      if (below !== undefined) this.setFocusedEntry(below);
      // The claim flag alone changes the keyboard target even when there is
      // nothing below to focus.
      this.updateKeyboardFocus();
      return true;
    }
    this.lastConsumedChord = { signature, at: now };
    return true;
  }

  /**
   * Move focus one step along the tab ring and return whether it moved. The
   * ring is the one `entries` list in order — never a second focus source.
   * With a claim active its entry is the only candidate (everything below is
   * inert, and the ring may not walk out of the claim).
   *
   * Without a claim, the ring has ONE stop per TREE, at that tree's first
   * entry: an entry whose content is portaled shares its opener's input
   * target, so it is the same stop, never a second one. Keeping first
   * occurrences is what makes `[B1, B2, B3, O(≡B2)]` ring `B1, B2, B3` in
   * both directions instead of stopping on B2 again via O. An entry whose
   * input target is no surface in the stack is an orphan (its opener was
   * disposed) and is not a stop at all.
   */
  private advanceFocus(direction: 1 | -1): boolean {
    if (this.entries.length === 0) return false;
    const live = new Set(this.entries.map((entry) => entry.surface));
    const claimIndex = this.activeClaimIndex();
    if (claimIndex !== -1) {
      const claim = this.entries[claimIndex]!;
      // A claim whose content lived in a disposed tree (its opener went away)
      // is an orphan, so it may never become the focused surface. Keep a live
      // focus if one is already held; otherwise fall back the way a removal
      // does. Everything below the claim is inert, so the ring cannot walk to
      // a lower entry here.
      if (live.has(claim.inputTarget)) {
        this.setFocusedEntry(claim);
        return true;
      }
      if (this.focusedEntry !== null && live.has(this.focusedEntry.inputTarget)) return false;
      this.setFocusedEntry(this.focusAfterRemoval(claimIndex, claim.opener));
      return this.focusedEntry !== null;
    }
    const ring: Entry[] = [];
    const seen = new Set<ComposerSurface>();
    for (const entry of this.entries) {
      const target = entry.inputTarget;
      if (!live.has(target) || seen.has(target)) continue;
      seen.add(target);
      ring.push(entry);
    }
    if (ring.length === 0) {
      this.setFocusedEntry(null);
      return false;
    }
    const current = this.focusedEntry?.inputTarget;
    const start = current === undefined ? -1 : ring.findIndex((entry) => entry.inputTarget === current);
    if (start === -1) {
      // Focus names no live stop (empty before now, or orphaned): enter the
      // ring at the edge the direction comes from.
      this.setFocusedEntry(direction === 1 ? ring[0]! : ring[ring.length - 1]!);
      return true;
    }
    if (ring.length === 1) return false;
    this.setFocusedEntry(ring[(start + direction + ring.length) % ring.length]!);
    return true;
  }

  // Index of the topmost claimed entry, or -1 when nothing claims the keyboard.
  private activeClaimIndex(): number {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      if (this.entries[i]!.claim) return i;
    }
    return -1;
  }

  // Base regions are contiguous at the bottom of the stack; this is where the
  // band ends and the overlay stack begins.
  private baseBandEnd(): number {
    let end = 0;
    while (end < this.entries.length && !this.entries[end]!.overlay) end++;
    return end;
  }

  private handleOuterResize(): void {
    // A resize handler may unmount a root (and dispose its surface), which
    // edits the list — walk a snapshot.
    for (const entry of [...this.entries]) entry.surface.notifyOuterResize();
    this.scheduleCompose();
  }

  private compose(): void {
    this.commitScopes();
    const { width, height } = this.screenSize();
    // Layers follow the entry order: bottom-to-top. Each layer carries its own
    // region rect as the clip, so a buffer painted for an older (larger) rect
    // cannot spill into a neighbour.
    const layers: BufferLayer[] = [];
    for (const entry of this.entries) {
      const surface = entry.surface;
      const buffer = surface.lastDrawnBuffer();
      if (buffer === null) continue;
      const rect = surface.regionRect();
      // A scrim is the compositor's effect, not a property of the content
      // buffer (surface buffers are opaque): a dim-only layer under the content,
      // with a screen-wide clip, so the cells below keep their glyphs.
      if (entry.scrim) {
        layers.push({
          buffer: EMPTY_SCRIM_BUFFER,
          origin: { x: 0, y: 0 },
          clip: { left: 0, top: 0, width, height },
          scrim: true,
        });
      }
      layers.push({ buffer, origin: { x: rect.left, y: rect.top }, clip: rect });
    }
    const composed = composeBuffers(width, height, layers);
    // A selection over text that changed is a lie: drop it when the newly
    // composed cells differ from the ones it was made on, exactly as the
    // single-root controller's `observe` does.
    if (this.highlight.length > 0 && this.selectionChanged(composed)) this.clearSelectionState();
    this.lastComposed = composed;
    this.outer.draw(this.highlight.length === 0 ? composed : applySelection(composed, this.highlight));
  }

  private selectionChanged(buffer: Buffer): boolean {
    const size = this.selectionFrameSize;
    if (size !== null && (buffer.width !== size.width || buffer.height !== size.height)) return true;
    return selectedChars(buffer, this.highlight) !== this.selectionSnapshot;
  }

  // Commit the captures made since the last frame: one set per surface, merged
  // when a surface painted more than once (its own frame and a portal's). A
  // surface that did not paint keeps what it reported last time.
  private commitScopes(): void {
    if (this.pendingScopes.size === 0) return;
    for (const [surface, captures] of this.pendingScopes) {
      if (captures.length === 1) {
        this.capturedScopes.set(surface, captures[0]!);
        continue;
      }
      const scopes: SelectionScope[] = [];
      const unselectable: Rect[] = [];
      for (const captured of captures) {
        scopes.push(...captured.scopes);
        unselectable.push(...captured.unselectable);
      }
      this.capturedScopes.set(surface, { scopes, unselectable });
    }
    this.pendingScopes.clear();
  }

  private screenSize(): { width: number; height: number } {
    const size = this.outer.size();
    let contentWidth = 0;
    let contentHeight = 0;
    for (const entry of this.entries) {
      const rect = entry.surface.regionRect();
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
  private layers = new Map<object, SurfaceLayer>();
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
  /** Render roots currently attached (`Backend.attachRenderer`), counting. */
  private renderers = 0;
  private readonly resizeHandlers = new Set<() => void>();
  private readonly focusHandlers = new Set<() => void>();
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

  /**
   * The surface's own root's frame — the base layer, always at the bottom of
   * the stack. A portal's frames land above it through `attachLayer`'s slot,
   * so a surface can host both at once: see docs/composing.md (the portal
   * frame rule).
   */
  draw(buffer: Buffer): void {
    if (!this.alive) return;
    this.layers.set(BASE_LAYER, { frame: buffer });
    this.recomposeLayers();
    if (this.kind === 'fit') this.observeFit(this.buffer ?? buffer);
    this.composer.scheduleCompose();
  }

  /** The `PortalTarget.attachLayer` seam: one paint slot per tree that portals
   *  into this surface. Its frames layer above whatever else paints here (in
   *  draw order) and go away with `release()` — a portal that unmounts takes
   *  its frame with it (the stale-layer rule). */
  attachLayer(from: Backend): PortalPaintSlot {
    const key = {};
    let released = false;
    return {
      draw: (buffer: Buffer): void => {
        // A released slot is dead for good: a draw a dying adapter still had
        // in flight is dropped, never composited (the seam's own contract).
        if (!this.alive || released) return;
        this.layers.set(key, { frame: buffer, from });
        this.recomposeLayers();
        if (this.kind === 'fit') this.observeFit(this.buffer ?? buffer);
        this.composer.scheduleCompose();
      },
      release: (): void => {
        released = true;
        if (!this.layers.delete(key)) return;
        this.recomposeLayers();
        this.composer.scheduleCompose();
      },
      // The painted footprint the mouse walk reads: the bound of the frame
      // last drawn through this slot — the same rule the composition clips
      // by (painted cells, empties trimmed), and no rule besides.
      bounds: (): Rect | null => {
        const layer = this.layers.get(key);
        return layer === undefined ? null : this.layerBounds(layer);
      },
    };
  }

  /** Internal: the portal layer that owns this cell — its content bound, the
   *  rectangle the frame actually inked, is its footprint. Cells no layer owns
   *  reach the base root. Topmost first: later draws above. */
  portalLayerAt(x: number, y: number): SurfaceLayer | undefined {
    // Reverse insertion order — later draws above (the base's key is skipped;
    // the base composes first wherever it was drawn).
    const layers = Array.from(this.layers.entries());
    for (let i = layers.length - 1; i >= 0; i--) {
      const [key, layer] = layers[i]!;
      if (key === BASE_LAYER) continue;
      const bounds = this.layerBounds(layer);
      if (bounds === null) continue;
      if (x >= bounds.left && x < bounds.left + bounds.width && y >= bounds.top && y < bounds.top + bounds.height) {
        return layer;
      }
    }
    return undefined;
  }

  /** Recompose the frame from the layers: the base first, every portal above
   *  it in draw order. One layer stays byte-identical — the single-painter
   *  path is untouched, scan and all. */
  private recomposeLayers(): void {
    const layers: SurfaceLayer[] = [];
    const base = this.layers.get(BASE_LAYER);
    if (base !== undefined) layers.push(base);
    for (const [key, layer] of this.layers) if (key !== BASE_LAYER) layers.push(layer);
    if (layers.length === 0) return;
    if (layers.length === 1) {
      this.buffer = layers[0]!.frame;
      return;
    }
    let width = 0;
    let height = 0;
    for (const { frame } of layers) {
      width = Math.max(width, frame.width);
      height = Math.max(height, frame.height);
    }
    const stack: ContentLayer[] = layers.map((layer) => ({ frame: layer.frame, bounds: this.layerBounds(layer) }));
    this.buffer = composeLayers(width, height, stack);
  }

  // The layer's inked bound, computed once per frame (a draw replaces the
  // layer entry, so the cache lives exactly as long as its frame does).
  private layerBounds(layer: SurfaceLayer): Rect | null {
    if (layer.bounds === undefined) layer.bounds = contentBounds(layer.frame);
    return layer.bounds;
  }

  onKey(handler: (key: Key) => unknown): () => void {
    if (!this.alive) return () => {};
    const wasEmpty = this.keyHandlers.size === 0;
    this.keyHandlers.add(handler);
    if (wasEmpty) this.composer.surfaceKeyHandlersChanged();
    return () => {
      if (this.keyHandlers.delete(handler) && this.keyHandlers.size === 0) {
        this.composer.surfaceKeyHandlersChanged();
      }
    };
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

  /** The `Backend.isFocused` seam: whether a key would reach this tree now. */
  isFocused(): boolean {
    return this.alive && this.composer.keyboardTarget() === this;
  }

  /** The `Backend.onFocusChange` seam. A subscription on a dead surface is a
   *  no-op, like every other subscription here. */
  onFocusChange(handler: () => void): () => void {
    if (!this.alive) return () => {};
    this.focusHandlers.add(handler);
    return () => { this.focusHandlers.delete(handler); };
  }

  /** Internal: the keyboard answer changed — the composer calls the loser
   *  first, then the winner. Silent once the surface is gone. */
  notifyFocusChange(): void {
    if (!this.alive) return;
    for (const handler of [...this.focusHandlers]) handler();
  }

  origin(): { x: number; y: number } {
    return { x: this.rect.left, y: this.rect.top };
  }

  move(rect: Rect): void {
    if (!this.alive) return;
    const next = normalizeRect(rect);
    if (this.kind === 'fit') {
      // A fit region owns its size — move()'s rect never sets it — but the
      // room at the new origin is its new cap, so what it settled at may no
      // longer fit. The measure/settle cycle runs once more against the new
      // caps: the root lays out at the measuring width (content wider than the
      // old settlement can grow into the room) and the next draw settles at
      // min(content, the new cap) — a region moved against the edge shrinks.
      this.rect = { ...this.rect, left: next.left, top: next.top };
      this.rect = {
        left: this.rect.left,
        top: this.rect.top,
        width: Math.min(this.rect.width, this.capWidth()),
        height: Math.min(this.rect.height, this.capHeight()),
      };
      this.fitPhase = 'normal';
      if (this.buffer !== null) this.observeFit(this.buffer);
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
    this.layers.clear();
    this.keyHandlers.clear();
    this.resizeHandlers.clear();
    // Clear before detach: the composer's focus reconciliation must not call
    // listeners of a root that is being torn down.
    this.focusHandlers.clear();
    for (const stop of [...this.schemeUnsubs]) stop();
    // detach() reconciles the outer key subscription with the handlers just
    // dropped, and schedules the frame that no longer paints this surface.
    this.composer.detach(this);
  }

  /** Internal: the last frame the root painted, or null before its first draw. */
  lastDrawnBuffer(): Buffer | null {
    return this.buffer;
  }

  /** Internal: whether any root rendered into this surface is listening for keys. */
  hasKeyHandlers(): boolean {
    return this.keyHandlers.size > 0;
  }

  /**
   * The `Backend.attachRenderer` seam: a render root attached to this surface.
   * Only a real render attach counts — a subscriber of `onResize` or any other
   * public method is application code and flips nothing. This is the explicit
   * ownership marker `Entry.inputTarget` reads (see there).
   */
  attachRenderer(): () => void {
    if (!this.alive) return () => {};
    this.renderers += 1;
    // An overlay's input target flips with its first real attach (see
    // Entry.inputTarget), so the keyboard answer — and the notification —
    // moves with the renderer, not with the surface's creation.
    this.composer.updateKeyboardFocus();
    return () => {
      this.renderers = Math.max(0, this.renderers - 1);
      this.composer.updateKeyboardFocus();
    };
  }

  /**
   * The `Backend.captureScopes` seam: the selection geometry this surface's
   * last paint drew, in its own frame coordinates. Forwarded to the composer,
   * which owns the one selection over the composed screen.
   */
  captureScopes(captured: CapturedScopes): void {
    if (!this.alive) return;
    this.composer.recordScopes(this, captured);
  }

  /** Internal: whether a render root is currently attached to this surface. */
  hasAttachedRenderer(): boolean {
    return this.renderers > 0;
  }

  /**
   * Internal: hand one key to this surface's subscribers, stopping at the first
   * that consumes it — the same dispatch order `makeKeySource` uses inside a
   * root. Only the composer calls this, and only while the surface is the
   * active claim, the focused surface, or the input target under the pointer —
   * that is the whole of "inert": no handler is ever reached.
   */
  deliverKey(key: Key): boolean {
    if (!this.alive) return false;
    for (const handler of [...this.keyHandlers]) {
      if (handler(key) === true) return true;
    }
    return false;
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
      // settles the region at the content size again.
      this.fitPhase = 'normal';
      this.fitWidth = this.measureWidth();
    }
    // The rect is clamped now so a compose before the next draw cannot paint
    // past the new caps. A fit region settles from content and can grow back;
    // a rect region keeps its size when the screen grows, but a resize shrinks
    // it to the remainder — what fits between its origin and the new edge.
    this.rect = {
      left: this.rect.left,
      top: this.rect.top,
      width: Math.min(this.rect.width, this.capWidth()),
      height: Math.min(this.rect.height, this.capHeight()),
    };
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

  // `onResize` fires when a region's reported size actually changed — a resize
  // never relayouts a rect region beyond the remainder clamp above, and never
  // grows it back.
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

  // The widest the region may be: `maxWidth` when given, else the columns left
  // of its origin — a region near the right edge must not reach into cells the
  // composer would clip. An origin past the edge leaves no room; the region
  // keeps one cell (clipped away by the composer) rather than collapsing to a
  // negative size.
  private capWidth(): number {
    const outer = this.outer.size().width;
    const available = Number.isFinite(outer) ? Math.max(0, Math.floor(outer)) : Number.POSITIVE_INFINITY;
    const room = Number.isFinite(available)
      ? Math.max(1, available - this.rect.left)
      : Number.POSITIVE_INFINITY;
    const bounded = Math.min(this.maxWidth ?? room, room);
    return Number.isFinite(bounded) ? Math.max(0, Math.floor(bounded)) : 0;
  }

  // The tallest the region may be, clamped by its origin the same way;
  // `Infinity` when the outer is unbounded.
  private capHeight(): number {
    const outer = this.outer.size().height;
    const available = Number.isFinite(outer) ? Math.max(0, Math.floor(outer)) : Number.POSITIVE_INFINITY;
    const room = Number.isFinite(available)
      ? Math.max(1, available - this.rect.top)
      : Number.POSITIVE_INFINITY;
    const bounded = Math.min(this.maxHeight ?? room, room);
    return Number.isFinite(bounded) ? Math.max(0, Math.floor(bounded)) : Number.POSITIVE_INFINITY;
  }
}

/**
 * An overlay is a surface whose entry sits in the overlay band. Closing it is
 * disposing it: the entry leaves the stack (composition and routing both read
 * the one list), its handlers go quiet, and the claim it held is simply the
 * topmost claimed entry no longer being there.
 */
class OverlaySurface extends ComposerSurface implements OverlayHandle {
  close(): void {
    this.dispose();
  }

  // An overlay's geometry is its spec. Moving it would desynchronize the
  // region from the size the opener asked for; close and reopen instead.
  move(_rect: Rect): void {}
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

// The wheel is the only pointer gesture that may never become a backdrop event:
// modality makes everything below a claim deaf, wheels included.
function isWheel(key: Key): boolean {
  return key.name === 'wheelup' || key.name === 'wheeldown';
}

// The break-glass chord's shape: a control chord, per `docs/input.md` — a key
// with Ctrl or Meta, never a typed character. A fast typist inside a modal must
// not release its claim by pressing the same letter twice.
function isChord(key: Key): boolean {
  return key.ctrl || key.meta;
}

// Identity of a chord for the break-glass window: the key and its modifiers.
// A plain letter and Ctrl+letter are different chords, as they should be.
function chordSignature(key: Key): string {
  return `${key.name}${key.ctrl ? ':ctrl' : ''}${key.meta ? ':meta' : ''}${key.shift ? ':shift' : ''}`;
}

// A rect from a surface's frame coordinates onto the composed screen.
function translateRect(rect: Rect, at: { x: number; y: number }): Rect {
  return { left: rect.left + at.x, top: rect.top + at.y, width: rect.width, height: rect.height };
}

// The lead cell of a wide glyph, so a selection anchor on its right half means
// the glyph (the same rule the single-root controller applies).
function leadAt(buffer: Buffer, x: number, y: number): number {
  return x > 0 && buffer.get(x, y).char === '' ? x - 1 : x;
}

// The characters a selection covers, as one string — the cheap fingerprint the
// content check compares between composed frames.
function selectedChars(buffer: Buffer, segments: readonly SelectionSegment[]): string {
  let out = '';
  for (const segment of segments) {
    for (let x = leadAt(buffer, segment.x0, segment.y); x < segment.x1; x++) {
      out += buffer.get(x, segment.y).char;
    }
  }
  return out;
}
