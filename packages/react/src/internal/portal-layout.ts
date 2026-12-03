import { createContext, useContext, type Context, type ReactNode } from 'react';
import type { Container, PortalSurfaceHit, PortalTarget, Yoga } from '@flowtty/core/host';

/**
 * One portal root per target, per render tree: children of a `<Portal>` land
 * in their own `Container` (their own Yoga root), and the tree's draw pass
 * lays each one out against `target.size()` and paints it into
 * `target.draw(...)` — never into the opener's frame. Registered here so the
 * walk can mirror the paint order: portals above their target's base, later
 * portals above earlier ones.
 *
 * A tree with no portals pays nothing: `list()` hands out the (empty) live
 * array — no allocation, no layout, one skipped iteration in `draw()`.
 */
export class PortalLayout {
  private readonly order: PortalSurfaceHit[] = [];
  private readonly byTarget = new Map<PortalTarget, PortalSurfaceHit>();
  private readonly refcount = new Map<PortalTarget, number>();
  private readonly yoga: Yoga;

  constructor(yoga: Yoga) {
    this.yoga = yoga;
  }

  /** The surface for `target`, created on first use and shared by every
   *  `<Portal>` in this tree that names the same target. */
  acquire(target: PortalTarget): PortalSurfaceHit {
    const count = this.refcount.get(target) ?? 0;
    if (count > 0) {
      this.refcount.set(target, count + 1);
      return this.byTarget.get(target)!;
    }
    const surface: PortalSurfaceHit = { target, container: { children: [], Yoga: this.yoga } };
    this.refcount.set(target, 1);
    this.byTarget.set(target, surface);
    this.order.push(surface);
    return surface;
  }

  /** One `<Portal>` let go of `target`; the root is dropped with the last. */
  release(target: PortalTarget): void {
    const count = this.refcount.get(target) ?? 0;
    if (count <= 1) {
      this.refcount.delete(target);
      const surface = this.byTarget.get(target);
      this.byTarget.delete(target);
      if (surface !== undefined) {
        const at = this.order.indexOf(surface);
        if (at >= 0) this.order.splice(at, 1);
      }
      return;
    }
    this.refcount.set(target, count - 1);
  }

  /** This tree's portal roots in paint order (root-list iteration order). */
  list(): readonly PortalSurfaceHit[] {
    return this.order;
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
