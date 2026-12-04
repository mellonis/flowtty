// Clicks and hover on the committed frame, delivered to host instances — the
// mouse's counterpart of the selection controller. One hit walk per mouse key
// (portal roots first, then the frame — mirroring what paints on top); a click
// goes to the nearest box with `onClick` up the chain from the topmost box
// under the cell, hover to every box with `onHoverChange` the chain passes
// through, only on change. Boxes whose input scope is muted
// (`inert`, the page under an open dialog) are skipped. React-free: the
// adapter creates one, feeds it every key before its own subscribers, and
// calls `observe()` after each paint. See docs/input.md (clicks and hover).
import type { Key } from '../keys.js';
import { hitTest, type HitBox } from './hitTest.js';
import type { Container, Instance } from './host.js';
import { contentHeight } from './layout.js';
import type { PortalSurfaceHit } from './portalTarget.js';

// Shared empties for the optional mouse host fields — a no-portal tree
// allocates nothing per hit.
const ZERO = { x: 0, y: 0 };
const EMPTY_PORTALS: readonly PortalSurfaceHit[] = [];

export interface MouseHost {
  /** The laid-out tree, hit-tested when a key arrives. */
  container: Container;
  /**
   * This tree's portal roots — subtrees laid out against another surface and
   * painted into it (`<Portal>`). Hit-tested before the frame, topmost first:
   * their contents paint above their target's base, and the walk mirrors that
   * paint order. Absent (or empty) for a tree with no portals — the only walk
   * is the frame's, exactly as before.
   */
  portals?: () => readonly PortalSurfaceHit[];
  /**
   * Where the root's own frame sits on the screen — the same space
   * `PortalTarget.origin()` reports. Pointer keys arrive in the root's frame
   * coordinates; portal hit-tests map them through both. Absent means (0, 0)
   * (a root that owns the whole screen).
   */
  origin?: () => { x: number; y: number };
}

// A hit chain with the muted boxes taken out — and everything under a muted
// box with them: a muted box is part of a muted subtree.
function liveChain(chain: readonly HitBox[]): Instance[] {
  const out: Instance[] = [];
  for (const { inst } of chain) {
    if (inst.props.mouseScope?.isMuted() === true) break;
    out.push(inst);
  }
  return out;
}

// The nearest box with `onClick` up the chain from the topmost box under the
// cell — a click's target, at either end of it. Null when nothing in the
// chain wants one.
function topmostClickable(chain: readonly Instance[]): Instance | null {
  for (let i = chain.length - 1; i >= 0; i--) {
    if (chain[i]!.props.onClick !== undefined) return chain[i]!;
  }
  return null;
}

export class MouseController {
  private readonly host: MouseHost;
  /** The press that may become a click: its cell, and the box that would get it. */
  private armed: { x: number; y: number; target: Instance } | null = null;
  /** Where the pointer was last seen, for `observe()`. */
  private cell: { x: number; y: number } | null = null;
  /** The boxes told they are hovered, outermost first. */
  private hovered: Instance[] = [];

  constructor(host: MouseHost) {
    this.host = host;
  }

  /**
   * Feed one key, before any `useInput` subscriber sees it. Returns true when
   * the key belongs to a click this controller delivers (the press that arms
   * it, the release that fires it): the caller withholds it from subscribers.
   */
  handle(key: Key): boolean {
    // A backdrop event is the claim's, not a position in any content (it is
    // outside the claim's region by definition): it belongs to the tree's
    // input handlers, which see `backdrop`, never to a box `onClick`. Only a
    // composing layer sets the flag; a plain key is untouched by this.
    if ((key as Key & { backdrop?: boolean }).backdrop === true) return false;
    switch (key.name) {
      case 'mousedown': return this.press(key);
      case 'mousedrag': this.armed = null; return false;
      case 'mouseup': return this.release(key);
      case 'mousemove': this.moveTo(key.x!, key.y!); return false;
      case 'mouseleave': this.cell = null; this.setHovered([]); return false;
      default: return false;
    }
  }

  /** A frame was painted: what is under the resting pointer may have changed. */
  observe(): void {
    if (this.cell !== null) this.moveTo(this.cell.x, this.cell.y);
  }

  /** Clear the hover; nothing is delivered after this. */
  dispose(): void {
    this.cell = null;
    this.armed = null;
    this.setHovered([]);
  }

  /**
   * The hit chain at a frame cell, portals first: a portal's contents paint
   * above their target's base, so the walk tries the portal roots topmost
   * first (reverse paint order — the draw pass's list order) and the frame
   * below. Coordinates are the root's frame cells; a portal's contents live
   * in their target's space, so the point is mapped through the two origins
   * (`backendOrigin` and `target.origin?.()` — both screen placement).
   *
   * A portal's footprint owns its cells the way paint does — and paint shows
   * what the footprint is. A layered target reports the bound its frames
   * actually inked (pixels decide, `PortalSurfaceHit.bounds`): inside it what
   * is there is the portal's frame, blank rows included — an empty chain
   * HELPS that decision stand: the cell is the portal's blank and nobody is
   * under it, so the walk ends and no hidden frame box beneath is clicked.
   * Outside the bound the frame is live again, exactly as paint shows it —
   * its box under the cell takes the click, and only where the frame has no
   * click of its own does a stretched portal box over the cell keep one. A
   * single painter's frame replaces the target wholesale, so its footprint is
   * the whole extent the frame paints at — the fiction holds there because
   * nothing shows beneath.
   *
   * Targets are tried in registration order for want of a better tie-break:
   * the order in which each tree registered its portals into its targets. A
   * composing layer's entry order is not visible from here (this walk knows
   * trees, not regions), so two portals of DIFFERENT trees into targets with
   * overlapping footprints cannot be told apart — a caveat, not a rule.
   */
  private chainAt(x: number, y: number): readonly HitBox[] {
    const portals = this.host.portals?.() ?? EMPTY_PORTALS;
    if (portals.length > 0) {
      const self = this.host.origin?.() ?? ZERO;
      // A stretched portal box over a cell outside its inked bound, holding a
      // click where the frame beneath has none (see the loop below).
      let stretched: readonly HitBox[] | null = null;
      for (let i = portals.length - 1; i >= 0; i--) {
        const { container, target, bounds } = portals[i]!;
        const at = target.origin?.() ?? ZERO;
        const px = x + self.x - at.x;
        const py = y + self.y - at.y;
        // The footprint the walk claims, and where it ends:
        //
        // - a layered target reports the bound the frames actually inked
        //   (`bounds()`): once the mapped point is inside it, what is there is
        //   the portal's frame — blank rows included — and the walk ends (an
        //   empty chain is the portal's blank, nobody beneath it); outside it
        //   the target's own frame shows again, so the walk falls through;
        // - a frame that inked nothing (`null`) owns no cells at all;
        // - a target that does not layer reports no bound: its frame replaces
        //   the target wholesale, so the footprint is the extent `paint` gave
        //   the frame — the target's size, or its content where the target is
        //   unbounded.
        const painted = bounds === undefined ? undefined : bounds();
        if (painted === null) continue;
        if (painted !== undefined) {
          const inside =
            px >= painted.left && py >= painted.top &&
            px < painted.left + painted.width && py < painted.top + painted.height;
          if (inside) return hitTest(container, px, py);
          // Outside the inked bound the target's own frame is the pixel, so
          // the frame decides beneath. A stretched box of the portal still
          // covers such a cell and keeps its click where the frame under it
          // has none — remembered as a fallback, decided after the frame.
          const chain = hitTest(container, px, py);
          if (stretched === null && topmostClickable(liveChain(chain)) !== null) stretched = chain;
          continue;
        }
        const { width, height } = target.size();
        const w = Number.isFinite(width) ? Math.max(0, Math.floor(width)) : 0;
        const h = Number.isFinite(height) ? Math.max(0, Math.floor(height)) : contentHeight(container);
        if (px >= 0 && py >= 0 && px < w && py < h) return hitTest(container, px, py);
      }
      // The frame beneath decides where it has a box of its own to click; only
      // its dead cells give the stretched portal box back its click.
      const frame = hitTest(this.host.container, x, y);
      if (stretched === null || topmostClickable(liveChain(frame)) !== null) return frame;
      return stretched;
    }
    return hitTest(this.host.container, x, y);
  }

  private press(key: Key): boolean {
    this.armed = null;
    if (key.button !== 'left' || key.x === undefined || key.y === undefined) return false;
    const target = topmostClickable(liveChain(this.chainAt(key.x, key.y)));
    if (target === null) return false;
    this.armed = { x: key.x, y: key.y, target };
    return true;
  }

  private release(key: Key): boolean {
    const armed = this.armed;
    this.armed = null;
    if (armed === null || key.x !== armed.x || key.y !== armed.y) return false;
    // The cell is hit-tested again, from scratch: a key between the press and
    // the release may have muted the target's scope (a dialog opened), removed
    // it from the tree (a list refreshed), or put a different box on top of the
    // same cell — the click must go only to the box that is still exactly what
    // the press armed, read fresh in case a re-render replaced its handler.
    if (topmostClickable(liveChain(this.chainAt(key.x, key.y))) !== armed.target) return false;
    const onClick = armed.target.props.onClick;
    if (onClick === undefined) return false;
    onClick(key);
    return true;
  }

  private moveTo(x: number, y: number): void {
    this.cell = { x, y };
    this.setHovered(liveChain(this.chainAt(x, y)).filter((inst) => inst.props.onHoverChange !== undefined));
  }

  // Tell the boxes that left, then the ones that entered. An instance that
  // lost its handler since it was told `true` is dropped without a callback:
  // it is no longer listening.
  private setHovered(next: Instance[]): void {
    const prev = this.hovered;
    this.hovered = next;
    for (const inst of prev) {
      if (!next.includes(inst)) inst.props.onHoverChange?.(false);
    }
    for (const inst of next) {
      if (!prev.includes(inst)) inst.props.onHoverChange?.(true);
    }
  }
}
