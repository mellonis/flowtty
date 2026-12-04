import type { Buffer } from '../cells.js';
import type { Container } from './host.js';

/**
 * Where one `<Portal>` paints: the surface a subtree of one tree lays out and
 * draws into instead of its own frame. Structurally a composing layer's region
 * (`@flowtty/compose`'s Surface satisfies this), so the React adapter types its
 * `target` prop here and never imports the composer.
 *
 * A surface is painted by one painter: either its own render root or a portal,
 * not both. A target that also hosts its own root shows whichever frame was
 * written last — the portal replaces the root's content instead of layering
 * over it — and pointer events for its cells resolve against the wrong tree.
 * Pick one per surface; see `docs/composing.md` (regions and the portal rule).
 *
 * The three methods are deliberately the smallest possible seam — the shape a
 * second render surface already has: a size to lay out against, a draw to
 * receive the painted frame, and (for pointer mapping) where its (0, 0) sits
 * on the screen. See `docs/internal/plans/separate-roots.md` ("Portal").
 */
export interface PortalTarget {
  /** The size the portal's children lay out against — their coordinate space. */
  size(): { width: number; height: number };
  /** Receive a frame painted at `size()`. Never the opener's own frame buffer. */
  draw(buffer: Buffer): void;
  /**
   * Where the target's (0, 0) sits on the screen, for mapping pointer events
   * into the portal children's coordinate space. Absent means the target's
   * origin is the screen's — the root's own frame at (0, 0).
   */
  origin?(): { x: number; y: number };
}

/**
 * One portal root as the mouse walk sees it: the container the portal's
 * children were laid out in, and the target that says where it sits on the
 * screen. The adapter fills these; `MouseController` maps pointer coordinates
 * through `target.origin()` to hit-test the portal contents.
 */
export interface PortalSurfaceHit {
  container: Container;
  target: PortalTarget;
}
