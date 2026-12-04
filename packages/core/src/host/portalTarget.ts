import type { Buffer } from '../cells.js';
import type { Backend } from '../backend.js';
import type { Container } from './host.js';
import type { Rect } from './layout.js';

/**
 * Where one `<Portal>` paints: the surface a subtree of one tree lays out and
 * draws into instead of its own frame. Structurally a composing layer's region
 * (`@flowtty/compose`'s Surface satisfies this), so the React adapter types its
 * `target` prop here and never imports the composer.
 *
 * A target that takes `attachLayer` paints in layers: a slot's frames layer
 * over whatever else paints into the surface (later draws above), and its
 * `release` drops them. One without the seam is a single painter: `draw`
 * behaves exactly as before. See `docs/composing.md` (the portal frame rule).
 *
 * The three methods are deliberately the smallest possible seam — the shape a
 * second render surface already has: a size to lay out against, a draw to
 * receive the painted frame, and (for pointer mapping) where its (0, 0) sits
 * on the screen. `attachLayer` is the one optional extra, and it only matters
 * where frames would otherwise replace each other. See
 * `docs/internal/plans/separate-roots.md` ("Portal").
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
  /**
   * Take a paint slot for `from` — the tree whose frame draws land here. The
   * slot carries its own `draw` so each frame is attributed to that tree; a
   * target that needs nothing but last-writer-wins omits the member.
   */
  attachLayer?(from: Backend): PortalPaintSlot;
}

/**
 * One portal's layer on a target: frames the owner draws, and a `release` that
 * takes the layer off again (a portal that unmounts takes its frame with it).
 */
export interface PortalPaintSlot {
  draw(buffer: Buffer): void;
  release(): void;
  /**
   * The bound of the frame last drawn — the rectangle it actually inked,
   * empties trimmed (`null` for a frame with no ink at all). A layered target
   * tracks it and the mouse walk reads it as the portal's painted footprint:
   * outside it the target's own frame shows and takes the click, inside it the
   * portal's rows are its own (blanks included). Absent on a slot that does
   * not track it: the footprint is then the whole extent the frames paint at,
   * which is what a single painter's frame means. Both footprints — this one
   * and the composing layer's — are the same rule: what was painted.
   */
  bounds?(): Rect | null;
}

/**
 * One portal root as the mouse walk sees it: the container the portal's
 * children were laid out in, and the target that says where it sits on the
 * screen. The adapter fills these; `MouseController` maps pointer coordinates
 * through `target.origin()` to hit-test the portal contents. `bounds` is the
 * portal's painted footprint on the target (`PortalPaintSlot.bounds`, the
 * layer this root's frames draw through); absent — a target that does not
 * layer — the footprint is the whole extent, as a single painter's frame is.
 */
export interface PortalSurfaceHit {
  container: Container;
  target: PortalTarget;
  bounds?: () => Rect | null;
}
