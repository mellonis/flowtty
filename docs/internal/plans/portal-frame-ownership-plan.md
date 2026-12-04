# Portal Frame Ownership Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A surface paints layers (its own root's frame plus portal frames above, in draw order) and a click goes to the tree whose pixels are there — plus the deferred batch the feature's final review parked.

**Architecture:** The draw seam grows an optional painter identity: `target.draw(frame, from)` passes the owner backend. `ComposerSurface` keeps a per-identity layer map (insertion order = paint order; the owner's own draw replaces its layer and keeps its position) and composes the stack into its buffer (whole frame rects: a portal's blank rows are its own). `routePointer` walks the layer stack topmost-first and delegates to the owner's own key stream (`from.deliverKey`) with the click mapped into the owner's frame; cells no layer above covers route as today. Everything else is pins, docs and the brief fixes below.

**Tech Stack:** TypeScript, React, vitest, npm workspaces.

**Spec:** `docs/internal/plans/portal-frame-ownership.md`

## Global Constraints

- Single-painter surfaces are byte-for-byte unchanged: frames, routing, the existing specs.
- Everything is additive: the second `draw` argument is optional; ordinary targets and backends see no new member.
- A portal's subtree (its handlers, its own `onClick`/`useInput` indirection) keeps its current input semantics — the wave changes *which tree's key stream receives* an arriving pointer, and its coordinates; it does not touch keyboard rules, `composer.focused`, claims or backdrop.
- Published docs cite `docs/*.md` only; English; no issue numbers/URLs. CHANGELOG entry lands with the behavior commit.
- Explicit types on exported declarations (oxc `.d.ts`).
- Scoped gates per task; one full `npm test` + `npm run typecheck` at the end (shared paths).

## Review Focus

1. Replace-by-owner edges: ONE tree with TWO `<Portal>`s into ONE target must stack in draw order and not replace one another (the identity is per (tree × target), verified by the draw order in `portalLayout.list()`).
2. Coordinate mapping: a delegated click must reach `from`'s key stream in `from`'s frame coordinates — the tree's own mouse controller maps it into the portal's frame from there; a mis-map hits the wrong box.
3. Blank cells: a portal's blank rows belong to the portal's frame (no click through to the base under it), and a fit-target's cells below its caps belong to nobody.
4. Claims/backdrop are unchanged: with a claim up, visuals and routing must look exactly as today in every existing claim spec.
5. The layer stack must not leak: a portal that detaches removes its layer; the composed buffer is what selection/fit/contentWidth see (`what is painted is what is copied` — existing pins must hold).

## File Structure

- `packages/core/src/backend.ts` — `draw(buffer, from?)`.
- `packages/core/src/host/portalTarget.ts` — the same optional parameter, documented.
- `packages/react/src/internal/render.ts` — the portal pass passes `backend`.
- `packages/compose/src/composeBuffers.ts` — `composeLayers(frames, width, height)` (whole-frame overlays in receive order).
- `packages/compose/src/Composer.ts` — `ComposerSurface` layers; `routePointer` ownership walk; the small fixes (hover clearing on claim activation; `routePointer` skips unpainted entries; fit `move()` re-measure; the `RouteEntry.surface` cast goes).
- `packages/compose/src/routing.ts` — route entry carries the paint set (painted booleans) where needed.
- `packages/core/src/host/mouse.ts` — a portal's footprint is its painted frame bound (clip/cap aware); `chainAt` caveat sentence.
- Tests: `packages/compose/src/layering.spec.ts` (new), plus additions to `packages/compose/src/routing.spec.ts`, `packages/compose/src/composer.spec.ts`, `packages/compose/src/selection.spec.ts`, `packages/react/src/components/Portal.spec.tsx`, `packages/examples/compose-simulator/scene.spec.tsx`.
- Docs: `docs/composing.md` (the rule replaces the limitation paragraph; the fit/resize sentence), `docs/writing-a-backend.md` (the `draw` parameter + the `chainAt` caveat), `CHANGELOG.md`.

---

### Task 1: Layered frames and pointer ownership

**Files:**
- Modify: `packages/core/src/backend.ts`, `packages/core/src/host/portalTarget.ts`, `packages/react/src/internal/render.ts`
- Create: `packages/compose/src/composeBuffers.ts` (`composeLayers`), `packages/compose/src/layering.spec.ts`
- Modify: `packages/compose/src/Composer.ts`, `CHANGELOG.md`, `docs/composing.md`

**Interfaces:**
- Produces:
  - `draw(buffer: Buffer, from?: Backend): void` (optional second arg; a painter identity)
  - `composeLayers(frames: readonly Buffer[], width: number, height: number): Buffer`
  - `ComposerSurface` layer map: `draw` replaces `from`'s layer, keeping its paint position; `undefined` marks the base layer.

- [ ] **Step 1: Write the failing tests** in `packages/compose/src/layering.spec.ts` (render roots into surfaces, portals via `@flowtty/react`):

```ts
describe('portal frame ownership', () => {
  test('a portal paints above the target root's frame — both are visible', async () => {
    // a surface with its own root ('BASE') and a tree portaling ('PORTALED')
    // at a rect over it: the frame shows PORTALED over the covered rows and
    // BASE elsewhere (the blank rows of the portal's frame are its own)
  });

  test('two portals of one tree into one target stack in draw order', async () => {
    // both portal frames land; the later-drawn one is on top at an overlap
  });

  test('a click on portaled pixels reaches the owner tree, not the target root', async () => {
    // a Button ('base') behind, a Button ('portal') over it: the click at the
    // portal button's cell presses 'portal'; the base button is untouched;
    // a click on bare cells presses 'base');
  });
});
```

- [ ] **Step 2: Run to verify failure**: `npx vitest run packages/compose/src/layering.spec.ts` — FAIL (the visible frame is last-writer-wins / the click reaches the target root).

- [ ] **Step 3: Implement the seam and the stack.** `draw(buffer, from?)` passes `from` (render.ts: `target.draw(portalFrame, backend)`). `ComposerSurface` keeps layers `{ frame, from }` in receive order; `undefined` marks the base (the surface's own root). A layer that draws again replaces its frame and keeps its position (`Map` key identity — that is what makes two portals of one tree stack rather than merge). `compose()` composes through `composeLayers` (a layer's frame replaces the rect it covers, blanks included). `routePointer` looks at the chosen surface's layers topmost-first: the topmost layer whose frame bounds contain the local cell and whose `from` is a different surface delegates to `from.deliverKey(key in from's frame: screen - from.origin())`. Cells no layer above covers route as today. The docs sentence in `composing.md` replaces the limitation paragraph; a CHANGELOG bullet with the behavior.

- [ ] **Step 4: Run to verify passing**: `npx vitest run packages/compose/src/layering.spec.ts packages/react/src/components/Portal.spec.tsx packages/compose/src/selection.spec.ts` — PASS.

- [ ] **Step 5: Commit** — `feat(compose): portal frames layer over the target, a click follows the pixels` (with the CHANGELOG bullet).

---

### Task 2: Footprint clip and the paint set

**Files:** `packages/core/src/host/mouse.ts`, `packages/compose/src/routing.ts`, `packages/compose/src/Composer.ts`, `packages/compose/src/routing.spec.ts`, `docs/writing-a-backend.md`

**Interfaces:**
- Consumes: the layer map from Task 1 (a layer's frame bounds are its painted bound).

- [ ] **Step 1: Failing tests.** In `routing.spec.ts`: a click on cells below a fit target's `maxHeight` cap reaches nobody (footprint = painted bound, clipped to the caps); a click between `overlay()` and the region's first paint reaches nobody (`routePointer` skips unpainted surfaces — the hit set is the paint set).
- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement.** `mouse.ts`'s portal footprint uses the drawn frame bound (clipped to the target's size); the caveat sentence in `chainAt`'s doc (cross-target ties are registration order; the composer's entry order is not visible here). `routePointer` consults `lastDrawnBuffer() === null` and drops the press for that entry.
- [ ] **Step 4: Run to verify passing**: `npx vitest run packages/compose/src/routing.spec.ts packages/compose/src/composer.spec.ts` — PASS.
- [ ] **Step 5: Commit** — `fix(compose): a portal's footprint is its painted frame; an unpainted surface hears no clicks`.

---

### Task 3: Fit `move()` and the rect-resize semantics

**Files:** `packages/compose/src/Composer.ts`, `packages/compose/src/composer.spec.ts`, `docs/composing.md`

- [ ] **Step 1: Failing tests** in `composer.spec.ts`: a settled fit region moved to `left = width - 10` re-settles at ≤ 10 wide (today it keeps its old width until content/size changes); a rect region created overhanging the edge shrinks to the remainder on an outer resize (pin the new semantic from the fit-cap clamp).
- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement.** `move()` on a fit region triggers the existing measure/settle cycle at the new caps; the rect-resize semantic gets its pin and one docs sentence ("a rect region is shrunk to the remainder on a resize; the docs' 'lays out' wording becomes 'settles' where it means settling").
- [ ] **Step 4: Run to verify passing.**
- [ ] **Step 5: Commit** — `fix(compose): a moved fit region re-settles; the rect-resize semantic is pinned`.

---

### Task 4: Hover, casts and wording

**Files:** `packages/compose/src/Composer.ts`, `packages/compose/src/routing.spec.ts`, `docs/composing.md`

- [ ] **Step 1: Failing test**: opening a claim clears the hover a pointer held on an inert tree's surface (the earlier `mouseleave` never reached it).
- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement.** On claim activation the composer sends a synthetic `mouseleave` to (or plainly clears the hovered state of) the outgoing hover owner; the `RouteEntry.surface` cast disappears (typed at creation); a docs comb for "lays out"→"settles"; the degenerate `focusAfterRemoval` stays documented (its comment is the TODO's home).
- [ ] **Step 4: Run to verify passing.**
- [ ] **Step 5: Commit** — `fix(compose): a claim clears the pointer's stale hover`.

---

### Task 5: Pin-hardening and the simulator's nits

**Files:** `packages/compose/src/routing.spec.ts`, `packages/compose/src/selection.spec.ts`, `packages/examples/compose-simulator/scene.spec.tsx`, `packages/examples/compose-simulator/scene.tsx`

- [ ] **Step 1:** Pins: `breakGlass: false` leaves every chord to the claim; a chord pair outside `breakGlassMs` window does not release; a drag inside the claim's region copies (the guard's complement); release does not close (an orthogonal assertion); the portal fallback identity compares cells.
- [ ] **Step 2: Run to verify failure** where the pin is new behavior; regression pins pass here as expected (they are expected to pass — record which is which).
- [ ] **Step 3: Fix** as each pin demands (the fixes are the point: the pins must prove them).
- [ ] **Step 4:** The simulator: assert the `Select` at the bottom edge of the left zone in the scene spec, align the toast store limits (spec 6 vs `main.tsx` 4) to one value.
- [ ] **Step 5: Run the whole task's scope**, then the **full gate** `npm test` + `npm run typecheck`.
- [ ] **Step 6: Commit** — `test(compose): the claim and break-glass pins' complement; the simulator's nits`.
