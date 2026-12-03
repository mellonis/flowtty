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
   * input. It is the entry itself today; a portal (a later task) moves the
   * content into the opener's tree, and only this field changes.
   */
  readonly inputTarget: Surface;
  /** Whether the entry claims the keyboard. */
  readonly claim: boolean;
  /** The entry's region on the composed screen, read live (it can move). */
  region(): Rect;
}

/** Where one pointer event goes, and in whose coordinate space. */
export interface RouteResult {
  /** The surface whose subscribers hear it — the entry's input target. */
  surface: Surface | null;
  /** The event position in that surface's local coordinates. */
  local: { x: number; y: number };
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
 * those is a `region` result in that entry's local coordinates. A pointer on
 * the claim's own screen territory but outside its region (the scrim, or the
 * inert entries below it) is a `backdrop` result for the claiming entry, in
 * the claim's coordinate space — the app decides whether that dismisses.
 * Without a claim, a pointer outside every region is a `drop`.
 */
export function routePointer(
  entries: readonly RouteEntry[],
  screen: { width: number; height: number },
  x: number,
  y: number,
): RouteResult {
  // Off-screen coordinates belong to no region and no claim plane.
  if (x < 0 || y < 0 || x >= screen.width || y >= screen.height) {
    return { surface: null, local: { x, y }, kind: 'drop' };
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
    const rect = entry.region();
    if (x < rect.left || y < rect.top || x >= rect.left + rect.width || y >= rect.top + rect.height) continue;
    return {
      surface: entry.inputTarget,
      local: { x: x - rect.left, y: y - rect.top },
      kind: 'region',
    };
  }

  if (claimIndex === -1) return { surface: null, local: { x, y }, kind: 'drop' };

  const claim = entries[claimIndex]!;
  const rect = claim.region();
  return {
    surface: claim.inputTarget,
    local: { x: x - rect.left, y: y - rect.top },
    kind: 'backdrop',
  };
}
