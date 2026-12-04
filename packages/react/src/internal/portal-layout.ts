import { createContext, useContext, type Context, type ReactNode } from 'react';
import type { Backend } from '@flowtty/core';
import type { Container, PortalPaintSlot, PortalSurfaceHit, PortalTarget, Yoga } from '@flowtty/core/host';

interface Entry {
  surface: PortalSurfaceHit & {
    /** The layer the frames land on (when the target offers slots); created
     *  with the first `attach`, released with the last `detach`. */
    slot?: PortalPaintSlot | null;
  };
  /** Live `<Portal>`s registered against the target (commit-paired count). */
  count: number;
}

/**
 * One portal root per target, per render tree: children of a `<Portal>` land
 * in their own `Container` (their own Yoga root), and the tree's draw pass
 * lays each one out against `target.size()` and paints it into
 * `target.draw(...)` — never into the opener's frame. `list()` walks them in
 * paint order: portals above their target's base, later portals above earlier
 * ones — the order the mouse walk mirrors.
 *
 * Rendering and registration are separate on purpose. `containerFor` is the
 * render-time lookup (an idempotent cache: one container per target, so every
 * render of every `<Portal>` naming the target hands its children the same
 * root); `attach` / `detach` are commit-paired (a React layout effect) and
 * alone decide what is drawn, and when the target offers paint slots, they
 * carry the layer lifecycle: a portal's frames arrive through its slot, and
 * `detach`'s release takes the layer off again.
 *
 * A tree with no portals pays nothing: `list()` hands out the (empty) live
 * array — no allocation, no layout, one skipped iteration in `draw()`.
 */
export class PortalLayout {
  private readonly order: PortalSurfaceHit[] = [];
  private readonly entries = new Map<PortalTarget, Entry>();
  private readonly yoga: Yoga;
  private readonly owner: Backend | undefined;

  constructor(yoga: Yoga, owner?: Backend) {
    this.yoga = yoga;
    this.owner = owner;
  }

  /** The surface for `target` — one Yoga root per target, stable identity for
   *  the life of the tree so portal elements never re-home their children. */
  containerFor(target: PortalTarget): PortalSurfaceHit {
    return this.entryFor(target).surface;
  }

  /** One committed `<Portal>` registered: the entry joins the draw list with
   *  the first, and leaves it with the last (`detach`). The first registration
   *  also takes the target's paint slot, if there is one to take. */
  attach(target: PortalTarget): void {
    const entry = this.entryFor(target);
    entry.count += 1;
    if (entry.count === 1) {
      const slot = this.owner === undefined ? null : (target.attachLayer?.(this.owner) ?? null);
      entry.surface.slot = slot;
      // The painted footprint the mouse walk reads (`PortalSurfaceHit.bounds`)
      // is the slot's own answer for the frames this root draws through it. A
      // slot that does not track bounds leaves it absent: the footprint is
      // then the whole extent, as a single painter's frame means.
      entry.surface.bounds = slot?.bounds === undefined ? undefined : () => slot.bounds?.() ?? null;
      this.order.push(entry.surface);
    }
  }

  /** The matching release for one `attach`. Balanced by construction — both
   *  sides run in React's commit, where a thrown-away render runs neither. */
  detach(target: PortalTarget): void {
    const entry = this.entries.get(target);
    if (entry === undefined || entry.count === 0) return;
    entry.count -= 1;
    if (entry.count === 0) {
      entry.surface.slot?.release();
      entry.surface.slot = null;
      entry.surface.bounds = undefined;
      const at = this.order.indexOf(entry.surface);
      if (at >= 0) this.order.splice(at, 1);
    }
  }

  /** This tree's portal roots in paint order (root-list iteration order).
   *  Each carries the slot its frames land on (`null` when the target does not
   *  do layers — then `draw` is the whole contract). */
  list(): readonly (PortalSurfaceHit & { slot?: PortalPaintSlot | null })[] {
    return this.order;
  }

  private entryFor(target: PortalTarget): Entry {
    let entry = this.entries.get(target);
    if (entry === undefined) {
      entry = { surface: { target, container: { children: [], Yoga: this.yoga } }, count: 0 };
      this.entries.set(target, entry);
    }
    return entry;
  }
}

/** What a `<Portal>` needs from the render root it belongs to. */
export interface PortalHost {
  /** The root's portal registry — the draw pass and the mouse walk read it. */
  readonly layout: PortalLayout;
  /** The root reconciler's `createPortal`: lands a subtree in a container. */
  createPortal(children: ReactNode, container: Container): React.JSX.Element;
}

/**
 * Provided by `render()` around the tree, so `<Portal>` can reach its own
 * root's registry and reconciler. Null outside a rendered tree (or under
 * `renderToString`, which has no second surface to paint into): a Portal then
 * renders its children in place, exactly like no target at all.
 */
export const PortalHostContext: Context<PortalHost | null> = createContext<PortalHost | null>(null);

export function usePortalHost(): PortalHost | null {
  return useContext(PortalHostContext);
}
