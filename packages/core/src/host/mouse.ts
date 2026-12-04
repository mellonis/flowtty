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
   * A portal's footprint owns its cells the way paint does: once the mapped
   * point is inside the target's painted area, what is there is the portal's
   * frame — blank rows included. An empty chain HELPS that decision stand:
   * the cell is the portal's blank and nobody is under it, so the walk ends
   * and no hidden frame box beneath is clicked. Outside the footprint the
   * frame is live again, exactly as paint shows it.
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
      for (let i = portals.length - 1; i >= 0; i--) {
        const { container, target } = portals[i]!;
        const at = target.origin?.() ?? ZERO;
        const px = x + self.x - at.x;
        const py = y + self.y - at.y;
        // The painted footprint: the extent `paint` gave the portal's frame —
        // the target's size, or its content where the target is unbounded.
        const { width, height } = target.size();
        const w = Number.isFinite(width) ? Math.max(0, Math.floor(width)) : 0;
        const h = Number.isFinite(height) ? Math.max(0, Math.floor(height)) : contentHeight(container);
        if (px >= 0 && py >= 0 && px < w && py < h) return hitTest(container, px, py);
      }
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
