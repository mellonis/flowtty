# Portal frame ownership: pixels decide where a click goes

Status: proposed (follow-up to `separate-roots.md`; replaces its documented
"one painter per surface" limitation).

## Intent

A surface is painted by one painter today: `draw()` stores the last frame
written, so a surface that has its own render root **and** is used as a
`<Portal>` target shows whichever tree painted last, and a click on portaled
pixels reaches the target's root instead of the tree that owns the handlers
(the T6 principle: input reaches the tree that owns the pixels). This design
gives a surface layers instead — and carries the deferred batch the feature's
final review parked.

## Goals

- A portal frame paints **above** its target's own frame; several portals into
  one surface stack in the order they are drawn.
- A pointer lands on the tree whose pixels are there: clicks on portaled cells
  reach the owner tree with coordinates in that portal's frame; the rest of the
  surface reaches its own root as today. With one painter nothing changes:
  byte-for-byte the current routing.
- The visible frame stays the frame: `lastDrawnBuffer`, fit measurement,
  content width and the composed selection all read what is painted, layers
  included ("what is painted is what is copied").
- The deferred batch lands in the same wave (see below).

## Non-goals

- No keyboard changes: keys keep their surface/claim rules (`composer.focused`,
  the ring, claims are untouched).
- No chrome; no automatic styling of portals.
- No new ordering seam for the mouse walk across targets (the caveat lands as a
  doc sentence; a host-order seam is a separate idea).

## The rules (chosen)

1. **Layers.** A surface paints from a stack of frames: its own root's frame at
   the bottom (the *base*), then one frame per portal draw, later draws above.
   One compose over the stack is the surface's `lastDrawnBuffer`.
2. **Pointer ownership.** The walk under a pointer, topmost layer first: the
   topmost layer whose painted footprint covers the cell takes the click,
   delivered to that layer's **owner tree** — the render root that drew it —
   with the pointer mapped into that tree's frame; a cell no layer above covers
   goes to the surface's own root, exactly as today. A layer's footprint is the
   cells it actually painted (its clip, caps applied — the fit-target's cells
   below a `maxHeight` cap are nobody's).
3. **Order ties.** Two layers over one cell: the later-drawn one wins — the
   same order the frames compose in. There is no second ordering.
4. **Ownership is a tree, not a surface.** The seam the adapter uses to draw
   into a target names the drawing root; the composer keeps the mapping
   layer → key stream of that root. The exact shape (an owner token on the draw
   call, or an attach-style span while painting) is settled in the plan — the
   rule above is what binds.
5. **No regressions with one painter.** A surface with only its own root, or
   only portals, behaves exactly as it does today; the new walk only takes over
   where frames actually stack.

## The deferred batch, same wave

- **Fit `move()` re-measures** (an already-settled fit region moved to an edge
  must re-settle at the new caps), with a pin.
- **Rect shrink on outer resize** — the new semantic from the fit-cap clamp:
  pinned, one docs sentence.
- **Stale hover under a claim** — a claim activation clears the hover of
  whoever held it; the pointer's leave may not reach the inert tree.
- **`routePointer` skips unpainted surfaces** — the hit set is the paint set
  (`lastDrawnBuffer() === null` is nobody's cell).
- **Pin-hardening**: `breakGlass: false`, the chord window expiring, the
  claim-guard's inside-the-claim copy half, release-vs-close orthogonality,
  cell-level fallback identity for portals.
- **Docs & cleanups**: the `chainAt` cross-target caveat sentence; "lays out"
  vs "settles" in `composing.md`; the `RouteEntry.surface` cast goes; the
  simulator's Select at the bottom edge gets its assertion and the toast limits
  agree.

## Tests (shape)

- Layering: a surface with its own root + one portal — the frame shows both;
  two portals stack in draw order; the single-painter pins pass untouched.
- Ownership: a click on portaled cells reaches the owner tree's handler with
  portal-frame coordinates and never the target's root; a click on bare cells
  reaches the target's root; under a claim nothing changes (backdrop rules).
- The batch's pins as named above.

## Docs

- `docs/composing.md`: the limitation paragraph becomes the rule (layers,
  ownership, ties); the fit/resize sentences; the `chainAt` caveat in
  `docs/writing-a-backend.md` or the mouse-walk doc.
- `CHANGELOG.md`: one `Unreleased` entry (the visible behavior: portals layer,
  clicks follow the pixels).
