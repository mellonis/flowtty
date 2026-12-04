# Separate render roots — regions, layers, portals (design)

Status: design, awaiting the person's approval. The conversation this came from is
captured in the flowtty issue "Separate render roots: a composer backend and screen
regions…"; this document is the settlement, not the transcript.

## Intent

flowtty runs one render root per `render()` and that root owns the whole backend:
one React tree, one buffer, one key fan-out. An app that embeds surfaces it does not
author — a host embedding plugin surfaces, each wanting its own components, its own
focus, its own repaint cadence — must fold everything into that one tree, so the
surfaces are only organically separated. One surface's re-render touches its
neighbours' layout; one surface's error is the host's error; one surface's key handler
can hear another's keys; the frame counters are process-wide ("two render roots in one
process see each other's boxes", `docs/app.md`).

**Separate render roots, each painting into a region of one screen, composed by a
backend of their own, make the isolation real.** Each surface is a full flowtty root —
its own tree, its own layout, its own commits — and a composer places the roots'
buffers into their regions and owns the terminal. This is a composing layer over the
`Backend` seam, nothing more.

## Goals

- Several roots on one screen, each in a region, each isolated in React, frames and input.
- Primitives only: the framework never learns the words *modal*, *toast*, *dropdown*.
- A global overlay order that any root may add to, claiming input downward only.
- One focus order for the composed screen (the web's sequential-focus model).
- The composed screen stays one text surface for selection and copy.
- Delivery that disturbs the `@flowtty/*` release line as little as possible.

## Non-goals / anti-goals

- No change to the single-root path: one tree, one buffer, today's fast path, unchanged.
- No new muting mechanism: quiet-below-a-claim is the `inert` flag the trees already obey.
- No window system: the person does not drag or resize regions; the app composes them.
- No change to the remote-plugin wire protocol; frames are frames.
- No second keyboard: there is one terminal, one claim, one focus order.

## Constraints (repo invariants that bind this work)

- Package DAG: `core` never imports react; adapters import `core/host`; backends import
  `core`. A composer is a backend-side adapter — it depends on `core`, and the portal
  seam lives in `core/host` + `@flowtty/react`, additive.
- `hitTest` mirrors `paint`'s traversal order — with several buffers this becomes
  "hitTest mirrors the composer's layer order", and both walks must stay in step.
- `onLayout` fires every paint: components diff before `setState`.
- Dev resolves to source: adding exports or a package touches `tsconfig.base.json`
  paths, `vitest.config.ts` aliases and `package.json` `exports` together.
- Exported declarations need explicit types (oxc dts); `.tsx` files import React;
  `packages/examples/tsconfig.json` is flat.
- Correctness gates: `npm test` + `npm run typecheck`. There is no lint step.

## The primitives

- **Region** — a rectangle or content-sized area of the screen given to a root: the
  size it lays out at, the clip it paints into, the coordinate space its mouse events
  arrive in. Size is a flag: `rect` (the composer assigns the geometry — screen zones)
  or `fit` (the root sizes to its content under caps the composer sets — overlays,
  popups, toasts). A region moves and resizes; the root inside re-lays out.
- **Layer** — an ordered stack of regions above other layers; the composer owns the
  inter-layer order. All overlays across roots live in **one global stack** (the
  browser's `top layer` shape), and what an overlay claims reaches **downward only** —
  it can never displace or disturb anything above it. **Insertion is by lineage: a new
  overlay enters just above the entry that opened it** — it covers its own ancestors
  and the regions, and never anything above its opener. A dialog opened from a dialog
  stacks over its parent (`DialogHost` semantics); a host's "write this file? y/n"
  opened earlier keeps the top against a plugin overlay opened later from a region
  below. Strict later-wins would let a plugin cover a pending host prompt; strict
  queueing would bury child dialogs under their parents; lineage gives both. (The
  ordering, not "who is allowed", is the policy — a host that wants veto adds policy on
  top.)
- **Portal** — a seam in a tree: children of one region's tree lay out and paint into a
  region of another layer. Pixels move, ownership does not: props, context, error
  boundary and the `done()` callback stay in the tree that opened the portal (the
  `createPortal` shape). An overlay region is its own area with its own stacking
  inside; the root inside its own region draws whatever it likes — the composer
  guarantees only the global order between areas.
- **Input rules** — two axes, never conflated. *Keys follow the keyboard claim* (an
  overlay that claims the keyboard confines focus to its stack entry — the
  `showModal()` shape). *Pointer events — clicks and wheels — follow the pointer*:
  delivered to the topmost region under the cursor, mapped into its coordinate space.
  One boundary rule closes the axis: **a pointer event on territory that is not any
  region of the top claim — the scrim, or anything below a claim — goes to the claiming
  entry as a backdrop event** (its claim plane spans the screen; the app decides whether
  a backdrop click dismisses), and nothing reaches what is below. Outside a claim, a
  pointer outside every region is dropped; entries ABOVE a claim keep normal region
  delivery — a claim reaches downward only. A wheel over inert territory not belonging
  to the claim is dropped: modality means everything below is deaf, wheels included.
- **Inert, not mute — enforced by delivery.** A claim makes everything below it deaf,
  and the composer enforces that at its own input routing: regions below the claim
  simply receive no keys, no pointer events, no hover. No tree is reached into and no
  new seam exists for this — the tree's own `inert` (`Box inert`, `DialogHost`'s gating,
  `useInput` capture) remains the *intra*-tree mechanism, with unchanged semantics. A
  tree cannot be made quiet by the composer touching its props; it is made quiet by
  hearing nothing.
- **Scrim** — a compositor effect: dim the cells below a region. Only the composer
  holds all the buffers and can do this; a root cannot see its neighbours' cells, so a
  translucent underlay is impossible without it.

What an app builds from these is its own business. A **modal window** is a region of a
top layer with a scrim, a keyboard claim and a stack inside itself (several open at
once — the top one live and bright, the ones below left visible underneath and quiet,
the `DialogHost` semantics). A **toast** is a small `fit` region of a side layer that
accumulates pushed content and claims nothing. A **dropdown** is a portal into a region
placed where it fits — the region is the clip, the portal is the escape. A third
overlaid thing tomorrow needs no framework change; that is the test of the abstraction.

## Settled semantics

**Focus — one order for the composed screen (the web model).** Focus navigation is
global, the way sequential focus navigation works on a web page: one tab order over the
whole composed screen, stitched from the trees (region order, then the order inside
each tree), skipping `inert` subtrees and hidden content, each tree contributing
through the `FocusGroup` it already has. An overlay that claims the keyboard confines
the order to its stack entry; when it closes, focus returns to where it was. The
composer stitches; it does not invent a second focus mechanism. It exposes
`focused: Surface | null` — the input target of the focused entry, so portaled content
names the tree that owns it; `null` when there is no surface to focus. A tree learns
that the keyboard left it through the surface's optional `isFocused()` /
`onFocusChange()` seam, so its focus styling — the caret included — follows the
composer with nothing to wire at the app level; see `compose-surface-focus.md`.

**`DialogHost` migration is a follow-up, not this milestone.** `<DialogHost>` keeps its
today implementation untouched (the single-root path stays literally unchanged); what
this design owes it is a seam with a **same-buffer fallback** — a portal target that is
the root's own top plane resolves to exactly today's behaviour when no composer exists —
so `DialogHost` *can* migrate onto the seam later and become its first in-tree consumer.
In this milestone the seam's first consumer is the compose package's own overlay
regions.

**Wheel — follows the pointer; keys follow focus.** A wheel event goes to the topmost
region under the cursor and dies there: it may chain up the ancestors inside that root's
tree, never into a neighbouring region — isolation means another surface's panes are
unreachable even by the wheel. A portaled popup under the pointer takes the wheel over
the region beneath it. Wheel coalescing (a chunk of reports → one key with `count`)
happens per region.

**Selection and copy — `selectionScope`, lifted across buffers.** A drag that starts
inside a scope is confined to it. A drag that starts outside every scope **and outside
a claim** copies the composed screen as one text, in visual line order, overlaid
regions included: what is painted is what is copied. A claim's floor holds on this axis
too: a press on its backdrop territory is the claim's event, never the start of a
screen selection of what it covers. Each tree reports its geometry after paint through
`Backend.captureScopes`, whose payload is `CapturedScopes { scopes, unselectable }` —
`scopes` binds a drag, `unselectable` is what a later surface's opted-out cells remove
from a scope beneath it. The existing precedence rule holds across buffers ("a region
painted before the scope is behind it": a dialog over a pane covers the pane for both
paint and copy).

**Ctrl+C / Ctrl+Z — the fall-through, and a break-glass.** The defaults keep today's
exact place (`docs/input.md`: a handler that consumes a key makes "the backend skip its
own default"). The key goes to the root holding the claim; its handlers may consume it;
only when none does does the backend default fire — Ctrl+C / Ctrl+D exit, Ctrl+Z
`suspend()` + `SIGTSTP`. Roots under the claim are out of the chain: inert means they
can neither steal the key nor protect the terminal. Suspend is local in its claim and
global in its effect (one terminal; `suspendKey?: false` stays the app's knob). The one
hole is a third-party surface consuming everything (`consume: '*'`) and trapping the
terminal: a **chord** — a Ctrl- or Meta-modified key, never a typed character — pressed
twice in quick succession **releases the keyboard claim** — everything below stops
being inert — and the next Ctrl+C exits normally. It is a composer option beside the
backend's `suspendKey`, on by default in composed mode.

**Sizing.** A region is `rect` (composer-assigned) or `fit` (content-sized under
composer caps: max width/height). Zones are `rect`; toasts and popups are `fit`.

**Alt-screen first; screen-global writes are forwarded.** Composed mode targets the
alt-screen backends; the probe host runs `TtyBackend` and uses no `<Static>` at all
(checked). `printStatic`, `bell`, `notify` and `copy` are already screen-global
one-writes, and the composer forwards them to the outer backend in call order — one
write per screen, "never inside `draw()`", silent after dispose, exactly as
`docs/writing-a-backend.md` states. Per-root static log lines are a non-goal: a root
that wants a log keeps a scrollbox in its region.

## Approaches considered

- **Region escalation** (a root temporarily claims a full-screen region for its
  overlay): rejected — the root re-lays out at the new size, two roots can claim at
  once, and the scrim still needs the composer; it makes screen ownership dynamic.
- **One tree, regions as convention** (today's shape, `DialogHost` per surface):
  rejected — this is the isolation-by-agreement the work exists to replace.
- **Modal as its own root, cross-root prop plumbing**: rejected — the modal's state,
  context and callbacks would live in a different tree from what opened it. The portal
  keeps one tree and moves only pixels and input.
- **Portal target = requested rectangle vs plane**: settled on planes with geometry
  owned by the tree inside (like `DialogHost` positions its dialogs) — uniform overlays;
  free rectangles would let every surface invent its own modal shape.
- **"Screen-wide is the host's privilege" vs "anyone may claim"**: rejected both —
  the axis is order, not identity (see the global stack). A host that wants veto adds
  policy on top.
- **A new muting concept for claims**: rejected — `inert` already means it, in every
  tree; a second flag with overlapping meaning is how frameworks rot.
- **Break-glass exits directly (double chord = exit)**: rejected — a surface binding
  Ctrl+C to copy (a tmux-era habit) would kill the app on a quick copy-copy. Releasing
  the claim is enough and always safe.

## Delivery

**Goal: hide the whole experiment behind one new package, `@flowtty/compose`, riding
the normal `@flowtty/*` alpha line.** That works only if the seam in `core` / `react`
is purely additive — new exports, no changed behaviour on the paths a single-root app
runs — which this design aims for and a spike (below) confirms first. The composer then
churns freely behind its own package's API; versions stay ordinary; plugins and their
compatibility gate notice nothing.

**Fallback if the seam is not additive: temporary packages with suffixed names** —
`@flowtty/core-compose`, `@flowtty/react-compose`, `@flowtty/tty-backend-compose`,
`@flowtty/inline-tty-backend-compose` — on a short-lived `compose` branch, alpha
versioning mirrored (`1.0.0-alpha.N`). The shield is the name: no caret range on
`@flowtty/*` reaches the line, and identical versions across the two names do not
collide. A same-scope suffix beats a separate scope (no new npm scope; `publish.mjs`
gains one append/strip `-compose` transform; migration back is that transform reversed).
The `core`-first word order: `core-compose` reads "core, compose edition"; the reverse
reads "the compose part of core" and lies.

The rule that keeps the fallback safe: **the probe process runs on one name set, whole,
with no aliases.** Aliasing a `@flowtty/*` name onto a compose copy is what would put
two physical copies of React / the reconciler in one process (the "Invalid hook call"
failure this project has hit); wholesale, a mistake fails loudly with module-not-found.

- Publishing stays through `npm run release:publish` (never by hand — it flips `exports`
  and restores them); the fallback's compose mode renames packages and internal
  dependencies and takes the mirror version; every package in lockstep.
- The probe host (a flow-assist branch) is the only consumer with direct `@flowtty`
  imports — the bundled and personal plugins go through `hostApi` and import no flowtty
  at all — so either delivery moves exactly one repo's imports.
- Plugins barely notice. Remote plugins speak frames, not versions; their protocol is
  unchanged. The compatibility gate (a manifest `flowtty` range, held to a single alpha)
  takes the usual one-string bump under the fallback and nothing at all under the goal.
- Graduation merges the branch. Under the fallback the suffixed packages are marked
  deprecated on npm and stay published — registries are append-only; "temporary" is a
  lifecycle, not an unpublish. Mirror numbers identify a line's *base*, not its content.

## What this milestone delivers

- The composing layer itself — composer, regions, layers, portals — packaged per the
  delivery section below (goal: one `@flowtty/compose` package).
- Tests and the composed test surface (several roots driven by one test, pointer events
  at screen coordinates, assertions on composed frames).
- **A mini simulator example** in `packages/examples` that plays the worked case end to
  end: two zones with independent roots, a toast corner accumulating pushed content, a
  centered modal with scrim and backdrop click, focus traversal across regions, wheel
  routing to the region under the pointer, the break-glass chord. The simulator is the
  stand-in for a real host — it is how this gets dogfooded without touching another
  repository.

Not in this milestone: the flow-assist probe branch (a follow-up with its own plan once
the framework is green), `DialogHost`'s migration onto the seam, and inline-mode /
per-root `printStatic`.

## The first question: is the seam additive?

Before any of the mechanism lands, a spike answers one question: **can the whole seam be
built from new exports only?** "Additive" is defined narrowly: no behaviour change on
the path a single-root app executes today, no new required configuration, no renamed or
reshaped public declaration. The seam has several touchpoints and the spike covers all
of them, not just portals:

- portals (children of one tree laying out in a coordinate space that is not their
  parent's — a second Yoga root per portal region — painting into another buffer,
  `hitTest` in the composer's layer order, mouse coordinates mapped through the region
  origin);
- selection lifted across buffers (selection state lives in `@flowtty/react` today);
- the focus stitch (exporting `FocusGroup` entries to the composer);
- `hitTest` keyed to the composer's layer order;
- per-root `onFrame` counters (process-wide in `core/host` today).

If the set is additive, delivery is `@flowtty/compose`. If it is not, delivery is the
`*-compose` fallback — one hard touchpoint does not silently ship as "mostly additive";
the decision records which touchpoint forced the fallback. Either way the design above
is unchanged. The spike is throwaway: it answers this and is discarded.

**Spike verdict (recorded 2026-12-04): all five touchpoints are additive.**
**Portals** — a second `Container` lays out and paints untouched (`computeLayout` /
`paint` / `hitTest` are container-generic), and React's portal protocol lands a subtree
in it with no host-config change: `appendChildToContainer` /
`insertInContainerBefore` / `removeChildFromContainer` already take any `Container`.
What remains is new exports plus optional hooks: `createPortal`, the `attachRenderer`
ownership seam (the attached root owns a surface's content and hears its input; without
one a portaled overlay follows its opener), and the flush ordering for portal clicks.
**Selection across buffers** — compose-side code over the already-exported pure parts
(`selectionText`, `unselectableProbe`, `applySelection`) reading the merged buffer;
`SelectionController` is unchanged per root. **The focus stitch** — an optional
`FocusGroup` registry hook plus `loopFocus={false}` at a tree's edge; without them
today's wrap-and-consume stays verbatim. **`hitTest` across buffers** — per-buffer walks
under the composer's layer order and region-origin mapping; the paint/hit mirror
relocates to that walk. **Per-root apply counters** — the tightest: `takeApplyCounts`
is process-wide (`host.ts`), so attribution would be either a new non-resetting peek
export beside it or adapter-internal wrapping of `createInstance` / `applyProps`, with
no signature change; this milestone leaves the counters process-wide (`docs/app.md`).
Nothing is non-additive, so **delivery is `@flowtty/compose`** on the normal alpha line —
not the `*-compose` fallback; no forcing touchpoint (the tightest, named for their
risk: the apply counters, the only seam needing new code in `core`'s commit path, and
the portal input hook in `react`).

## Left to the builder

- The composer buffer composition: per-region frame diffing vs one composed diff; what
  `size()` reports to each root (`fullScreen` flags, `Infinity` for `fit` regions).
- The portal mechanics the spike probes: Yoga roots per portal region, paint/hitTest
  order across buffers, the region-origin context a tree needs to position an anchored
  popup.
- The scrim's cell transform and its mask.
- The focus stitch: how `FocusGroup` entries are exported to the composer and how a
  claim confines the order (and what the implicit group of a `DialogHost` entry means
  in the global order).
- The break-glass chord's exact shape (which chord, what window, what "releases the
  claim" does when there is no claim — nothing) and its option name beside `suspendKey`.
- Per-root `onFrame` counters (today's are process-wide: "two render roots in one
  process see each other's boxes").
- The composed test surface: how a test drives several roots, sends a pointer event at
  screen coordinates, and asserts on composed frames.

## Known wrinkles (accepted)

- A portaled popup sits above every region buffer, so it also covers its own tree's
  in-root dialogs. Accepted: an overlay area owns its internal stacking, the root owns
  its in-region stacking; ordering is settled case by case.
- Under the fallback delivery, mirror numbers can be read as one line in conversation;
  the packages' `description` says which line they are.
