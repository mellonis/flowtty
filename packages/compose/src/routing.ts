import type { Key } from '@flowtty/core';
import type { Rect } from '@flowtty/core/host';
import type { Surface } from './Composer.js';

/**
 * A key as it reaches a composed surface. `backdrop` is set only on a pointer
 * event the composer rerouted to the claiming entry because it landed outside
 * that claim's own region (the scrim, or anything below the claim). The type is
 * compose-local on purpose: core's `Key` is untouched.
 */
export type SurfaceKey = Key & { backdrop?: boolean };

/**
 * What routing needs from one entry of the composer's stack — the same list,
 * in the same order, that composition paints. Nothing here is stored beside
 * that list.
 */
export interface RouteEntry {
  /** The surface the entry paints into. */
  readonly surface: Surface;
  /**
   * The surface whose tree owns the entry's content and therefore hears its
   * input. It is the entry itself where the entry owns its content; an
   * overlay whose content is portaled from another tree resolves to that
   * tree's surface, and reads live so the answer tracks where the content
   * lives (see `Entry.inputTarget`).
   */
  readonly inputTarget: Surface;
  /** Whether the entry claims the keyboard. */
  readonly claim: boolean;
  /** The entry's region on the composed screen, read live (it can move). */
  region(): Rect;
  /** Whether the entry has painted — the hit set is the paint set. A region
   *  that has not drawn a frame has no pixels to be under, so the walk skips
   *  it. Absent means painted. */
  painted?(): boolean;
}

/** Where one pointer event goes, and in whose coordinate space. */
export interface RouteResult<S extends Surface = Surface, P extends Surface = S> {
  /** The surface whose subscribers hear it — the entry's input target. */
  surface: S | null;
  /** The event position in that surface's local coordinates — the receiving
   *  root's frame cells, which is the coordinate space its tree (and any
   *  subtree it portaled elsewhere) reads pointer keys in. */
  local: { x: number; y: number };
  /**
   * The surface the hit ENTRY paints into — the region's own — and the point
   * in that surface's frame, or `null` on a drop or a backdrop (no region's
   * pixels are under the pointer there). Where content is portaled (an
   * overlay whose input target is its opener's tree) this differs from
   * `surface`/`local`, and the layers whose pixels own the cell live HERE —
   * a region's paint stack is its own, never its input target's.
   */
  paint: { surface: P; local: { x: number; y: number } } | null;
  /**
   * `region` — the pointer is over a live region (the entry's own input
   * target). `backdrop` — the pointer is off the top claim's region but the
   * claim still owns the screen, so it reaches the claim as a backdrop event.
   * `drop` — there is no live region there and no claim to own it.
   */
  kind: 'region' | 'backdrop' | 'drop';
}

/**
 * Route one pointer position through the stack. Pure: the composer owns the
 * chord/window state and the delivery.
 *
 * The two axes stay separate — pointer events follow the pointer, not the
 * keyboard claim. A claim makes everything strictly below it inaudible, so
 * only entries at or above the top claim take part; a pointer over one of
 * those is a `region` result for that entry's input target. A pointer on
 * the claim's own screen territory but outside its region (the scrim, or the
 * inert entries below it) is a `backdrop` result for the claiming entry's
 * input target — the app decides whether that dismisses. Without a claim, a
 * pointer outside every region is a `drop`.
 *
 * Positions are always mapped into the INPUT TARGET's coordinates (its
 * region's origin), never the entry's: the two differ once content is
 * portaled (an overlay whose pixels are drawn by the opener's tree), and the
 * receiving root's coordinate space is what its mouse walk and `useInput`
 * handlers agree on. Where the entry owns its own content the two are the
 * same surface and the mapping is identical to the region's own.
 */
export function routePointer<E extends RouteEntry>(
  entries: readonly E[],
  screen: { width: number; height: number },
  x: number,
  y: number,
): RouteResult<E['inputTarget'], E['surface']> {
  // Off-screen coordinates belong to no region and no claim plane.
  if (x < 0 || y < 0 || x >= screen.width || y >= screen.height) {
    return { surface: null, local: { x, y }, paint: null, kind: 'drop' };
  }

  // The topmost claimed entry is the one active claim; everything strictly
  // below it is inert, so the walk starts there instead of at the bottom.
  let claimIndex = -1;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i]!.claim) {
      claimIndex = i;
      break;
    }
  }
  const floor = claimIndex === -1 ? 0 : claimIndex;

  for (let i = entries.length - 1; i >= floor; i--) {
    const entry = entries[i]!;
    // Only painted surfaces are in the hit set: a region that has not
    // painted yet has no pixels to be under (the paint set is the hit set).
    if (entry.painted?.() === false) continue;
    const rect = entry.region();
    if (x < rect.left || y < rect.top || x >= rect.left + rect.width || y >= rect.top + rect.height) continue;
    const at = entry.inputTarget.origin();
    const painted = entry.surface.origin();
    return {
      surface: entry.inputTarget,
      local: { x: x - at.x, y: y - at.y },
      paint: { surface: entry.surface, local: { x: x - painted.x, y: y - painted.y } },
      kind: 'region',
    };
  }

  if (claimIndex === -1) return { surface: null, local: { x, y }, paint: null, kind: 'drop' };

  // The pointer is over no region's pixels — the scrim or inert territory —
  // so there is no paint stack to read: the claim's backdrop event stands.
  const claim = entries[claimIndex]!;
  const at = claim.inputTarget.origin();
  return {
    surface: claim.inputTarget,
    local: { x: x - at.x, y: y - at.y },
    paint: null,
    kind: 'backdrop',
  };
}
