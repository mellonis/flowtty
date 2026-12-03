import { createContext, useContext, type Context, type ReactNode } from 'react';
import type { Container, PortalSurfaceHit, PortalTarget, Yoga } from '@flowtty/core/host';

interface Entry {
  surface: PortalSurfaceHit;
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
 * alone decide what is drawn. A render React throws away runs no effect, so
 * it cannot register a portal: no entry lingers in `list()` to paint an empty
 * frame into a live target on every later commit.
 *
 * A tree with no portals pays nothing: `list()` hands out the (empty) live
 * array — no allocation, no layout, one skipped iteration in `draw()`.
 */
export class PortalLayout {
  private readonly order: PortalSurfaceHit[] = [];
  private readonly entries = new Map<PortalTarget, Entry>();
  private readonly yoga: Yoga;

  constructor(yoga: Yoga) {
    this.yoga = yoga;
  }

  /** The surface for `target` — one Yoga root per target, stable identity for
   *  the life of the tree so portal elements never re-home their children. */
  containerFor(target: PortalTarget): PortalSurfaceHit {
    return this.entryFor(target).surface;
  }

  /** One committed `<Portal>` registered: the entry joins the draw list with
   *  the first, and leaves it with the last (`detach`). */
  attach(target: PortalTarget): void {
    const entry = this.entryFor(target);
    entry.count += 1;
    if (entry.count === 1) this.order.push(entry.surface);
  }

  /** The matching release for one `attach`. Balanced by construction — both
   *  sides run in React's commit, where a thrown-away render runs neither. */
  detach(target: PortalTarget): void {
    const entry = this.entries.get(target);
    if (entry === undefined || entry.count === 0) return;
    entry.count -= 1;
    if (entry.count === 0) {
      const at = this.order.indexOf(entry.surface);
      if (at >= 0) this.order.splice(at, 1);
    }
  }

  /** This tree's portal roots in paint order (root-list iteration order). */
  list(): readonly PortalSurfaceHit[] {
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
