# Separate Render Roots (regions / layers / portals) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A composing layer — `@flowtty/compose` — that runs several flowtty render roots on one screen, each in a region of its own, with a global overlay stack, browser-like focus, pointer-directed wheel, and portals that move pixels between roots without moving state.

**Architecture:** A `Composer` wraps an outer `Backend` and hands each root a `Surface` — itself a `Backend` that the existing `render()` mounts on unchanged. Composition, layer order, scrims, input routing (pointer → topmost region; keys → keyboard claim; quiet below a claim by withheld delivery), selection and copy happen at the composer, over the composed buffer. Portals add one additive seam to `@flowtty/core/host` + `@flowtty/react`: children of one tree lay out and paint into a `PortalTarget` (a `Surface`), with a same-buffer fallback when there is none. A single-root app executes exactly the code it executes today.

**Tech Stack:** TypeScript, React (react-reconciler), Yoga (yoga-layout), vitest; npm workspaces; tsdown/oxc builds.

**Spec:** `docs/internal/plans/separate-roots.md` (the approved design; executors read plan and spec together).

## Global Constraints

- Correctness gates: `npm test` + `npm run typecheck` at the repo root. No lint step exists; do not add one.
- The package DAG never reverses: `@flowtty/core` imports no react; adapters import `@flowtty/core/host`; `@flowtty/compose` depends on `@flowtty/core` only (it hosts no React); `@flowtty/react` never learns `@flowtty/compose` exists (portals are typed structurally).
- Adding a package or an export touches THREE files together: `tsconfig.base.json` `paths`, `vitest.config.ts` `resolve.alias`, and `exports` in the package's `package.json` (dev entries point at `./src/index.ts`). `packages/examples/tsconfig.json` is FLAT — new aliases go there too.
- Exported declarations need explicit return types and `const` annotations (oxc dts, TS9007/TS9010 otherwise). Never switch the dts generator to `tsc`/`tsgo`; never add `isolatedDeclarations`.
- Every `.tsx` file imports React explicitly (the example runner uses classic JSX).
- Workspace deps use `"*"`, not `"workspace:*"`.
- Releases only via `npm run release:publish` (it flips `exports` and restores them); never publish by hand, never commit the flipped form.
- `hitTest` mirrors `paint`'s traversal order; whatever the composer's layer order becomes, both walks follow it.
- `onLayout` fires every paint: diff before `setState`.
- Commits: conventional style of this repo (`feat(compose): …`, `test(compose): …`, English); code comments and docs in English.
- `Infinity` must never reach `paint` / `new Buffer`; `size().height === Infinity` means an unbounded surface.

## Review Focus

1. A pointer event on the scrim — no region under it — must reach the claiming overlay as a backdrop event and never the regions below (Task 5).
2. A wheel whose region has hit its scroll end must not leak into the neighbouring region; isolation holds even for the wheel (Task 5).
3. The stack's lineage rule both ways: a child overlay stacks over its parent, and a later overlay from a foreign opener never covers an earlier claim (host's "y/n" vs plugin modal) (Task 4).
4. Ctrl+C semantics survive composition: consumed by the claim holder → outer default skipped; consumed by nobody → outer default fires (`true`/falsy to the outer `onKey` subscription); the break-glass chord releases the claim and swallows exactly that chord, never exits (Task 5).
5. A single-root `render()` on a plain backend must execute unchanged — the existing suites pass with no edits, and a portal-less tree pays one no-op check per frame (Task 6).

## File Structure

- `packages/compose/` — the new package (`@flowtty/compose`).
  - `src/Composer.ts` — `createComposer`, `Composer`, `Surface`, `OverlayHandle`, the layer/stack data model.
  - `src/composeBuffers.ts` — pure function composing region buffers into one screen `Buffer` (layer order, clipping, scrim dimming).
  - `src/routing.ts` — input routing: point → topmost surface, claims, backdrop events, wheel, break-glass counters.
  - `src/types.ts` — `Rect`, `RegionSize`, `SurfaceSpec`, `ComposerOptions`, re-exported from `src/index.ts`.
  - Tests colocated: `composeBuffers.spec.ts`, `routing.spec.ts`, `composer.spec.ts`, `integration.spec.ts` (the worked case).
- `packages/core/src/host/` — additive only: `portalTarget.ts` (the `PortalTarget` interface), one optional `captureScopes` hook on the backend contract's path in `paint` → `render.ts` glue (see Task 8).
- `packages/react/src/components/Portal.tsx` + `packages/react/src/internal/render.ts` — `Portal` and the portal layout/paint pass (Task 6).
- `packages/examples/src/compose-simulator.tsx` — the dogfood app (Task 9).
- `scripts/publish.mjs` — the delivery mode (Task 10).
- Docs: `docs/composing.md` (new page), `docs/writing-a-backend.md` + README touched where the contract is described (Task 10).

## Task 1: The seam spike (throwaway — answers the delivery question)

Deliberately NOT TDD: it is a throwaway probe, discarded after it answers. Its deliverable is a recorded decision.

**Files:**
- Scratch only (a `/tmp` spike or an uncommitted scratch dir — never merged). Nothing in `packages/` ships from this task.

**Interfaces:**
- Consumes: `createRoot`/`computeLayout`/`paint` bookkeeping in `packages/core/src/host/host.ts`, `render.ts`'s `draw()` loop, `hitTest.ts`, `takeApplyCounts`.
- Produces: a one-paragraph verdict appended to the Spec's status line: `Delivery: @flowtty/compose` or `Delivery: @flowtty/*-compose fallback`, naming which touchpoint (if any) is not additive.

- [ ] **Step 1: Probe the five seam touchpoints in one scratch file**

For each, answer "additive (new export / optional hook / no-op path) or not?":
portals (a subtree with its own Yoga root painted into a second buffer), selection across buffers (what `SelectionController` needs to see outside its own frame), the focus stitch (what a tree must report for Tab to escape it), `hitTest` across buffers, per-root apply counters.

- [ ] **Step 2: Run the existing suite untouched and confirm it passes**

Run: `npm test && npm run typecheck`
Expected: PASS — baseline before any seam work.

- [ ] **Step 3: Record the verdict in the Spec**

Append to `docs/internal/plans/separate-roots.md`'s "The first question" section one short paragraph: the verdict per touchpoint and the delivery decision. If one touchpoint is not additive, the decision is the fallback — do not rationalize "mostly additive".

- [ ] **Step 4: Delete the spike, commit the verdict**

```bash
git add docs/internal/plans/separate-roots.md
git commit -m "docs(compose): seam spike verdict — delivery is @flowtty/compose (or the *-compose fallback)"
```

## Task 2: `createComposer` + rect surfaces, two roots on one screen

**Files:**
- Create: `packages/compose/package.json`, `packages/compose/tsconfig.json`, `packages/compose/tsdown.config.ts`, `packages/compose/src/index.ts`, `packages/compose/src/types.ts`, `packages/compose/src/Composer.ts`, `packages/compose/src/composer.spec.ts`
- Modify: `tsconfig.base.json` (`paths`: `@flowtty/compose` → `packages/compose/src/index.ts`), `vitest.config.ts` (same alias), `packages/examples/tsconfig.json` (same alias, flat file)

**Interfaces:**
- Consumes: `Backend`, `Buffer` (from `@flowtty/core`); `render()` (from `@flowtty/react`) in tests only.
- Produces (used by every later task):

```ts
// packages/compose/src/types.ts — Rect is re-exported from @flowtty/core/host
// (core already owns it; compose redefines nothing)
export type { Rect } from '@flowtty/core/host';
export type RegionSize =
  | { kind: 'rect'; rect: Rect }
  | { kind: 'fit'; maxWidth?: number; maxHeight?: number };
export interface SurfaceSpec { size: RegionSize }
export interface ComposerOptions {
  breakGlass?: boolean;      // default true
  breakGlassMs?: number;     // default 400
}

// packages/compose/src/Composer.ts
export function createComposer(outer: Backend, options?: ComposerOptions): Composer;
export interface Composer {
  surface(spec: SurfaceSpec): Surface;           // a base-layer region
  overlay(spec: { opener: Surface; claim?: boolean; scrim?: boolean; size: RegionSize }): OverlayHandle;
  readonly focused: Surface;
  focus(surface: Surface): void;
  dispose(): void;
}
export interface Surface extends Backend {       // render(element, surface) just works
  readonly id: number;
  origin(): { x: number; y: number };            // screen placement — input/portal mapping
  move(rect: Rect): void;                         // rect surfaces only
  // fullScreen: true — a surface owns its region entirely (overlays are the
  // composer's job). bell / notify / copy / printStatic forward to the outer
  // backend in call order — one write per screen, never inside draw().
}
export interface OverlayHandle extends Surface {
  close(): void;
}
```

- [ ] **Step 1: Write the failing test**

In `packages/compose/src/composer.spec.ts`, with a `TestBackend(20, 4)` outer and TWO `render()` roots (a one-line `<Text>` each), asserting the outer's `lastFrame` shows both texts side by side: `renders two roots side by side, one per region`, the left text at columns 0–9, the right at 10–19. Plus: `surfaces forward bell/notify/copy to the outer backend, one write per screen` (a recording stub outer receives each call once, in call order).

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run packages/compose/src/composer.spec.ts`
Expected: FAIL — `createComposer` not found.

- [ ] **Step 3: Scaffold the package and implement `createComposer` + `Surface` (rect only)**

A `Surface` caches its root's last drawn `Buffer` and calls the composer's compose pass; the composer schedules ONE composition per `queueMicrotask` and draws the composed buffer to `outer`. `Surface.size()` is the region size; `onResize` fires when `move()` or an outer resize changes it. Keep `composeBuffers` out of this task — inline placement, no clipping yet.

- [ ] **Step 4: Run the test and the whole gates**

Run: `npx vitest run packages/compose/src/composer.spec.ts && npm test && npm run typecheck`
Expected: PASS, and the rest of the workspace stays green.

- [ ] **Step 5: Commit**

```bash
git add packages/compose tsconfig.base.json vitest.config.ts packages/examples/tsconfig.json
git commit -m "feat(compose): createComposer with rect surfaces — two roots composed on one screen"
```
## Task 3: `composeBuffers` — layer order, clipping, `fit` regions, scrim

**Files:**
- Create: `packages/compose/src/composeBuffers.ts`, `packages/compose/src/composeBuffers.spec.ts`
- Modify: `packages/compose/src/Composer.ts` (use the pure composer; `fit` surfaces)

**Interfaces:**
- Consumes: `Rect`, `RegionSize`, `Buffer` (`Buffer.from`-style construction and cell access per `packages/core/src/cells.ts`).
- Produces:

```ts
// packages/compose/src/composeBuffers.ts
export interface BufferLayer { buffer: Buffer; origin: { x: number; y: number }; scrim?: boolean; clip?: Rect }
export function composeBuffers(width: number, height: number, layers: BufferLayer[]): Buffer;
```

Layers arrive back-to-front; each is blitted at its origin, clipped to its `clip` rect intersected with the screen; a `scrim` layer first dims every cell below it (the existing dim attribute of `Style`, one step) inside its own rect, then blits. Pure function, no composer state.

- [ ] **Step 1: Write the failing tests**

In `composeBuffers.spec.ts`:
- `a higher layer paints over the one below` — two overlapping buffers, top wins cell-by-cell;
- `a layer is clipped to its rect and the screen` — a buffer larger than its clip drops the excess;
- `a scrim dims the cells below it and nothing outside its rect`;
- `a fit region's size is its content under the caps` — a `fit` surface with `maxWidth: 10` whose root lays out 20 wide gets a region 10 wide and re-lays out.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run packages/compose/src/composeBuffers.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `composeBuffers` and wire `fit` into `Composer`**

The blit copy is per-cell (styles included); dimming maps each colour to its dim variant through `@flowtty/core` colour helpers, or sets the dim attribute — one rule, applied uniformly. `fit` surfaces lay out against `maxWidth ?? outer.width`, then re-lay out at the content size (the `contentHeight`-style measurement `render.ts` already does for `Infinity`).

- [ ] **Step 4: Run tests and gates**

Run: `npx vitest run packages/compose && npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/compose
git commit -m "feat(compose): composeBuffers — layer order, clipping, fit regions, scrim"
```

## Task 4: The overlay stack — lineage insertion, claims, inert-by-delivery

**Files:**
- Create: `packages/compose/src/stack.spec.ts`
- Modify: `packages/compose/src/Composer.ts` (`overlay()`, the stack array, claim bookkeeping)

**Interfaces:**
- Consumes: `Surface`, `OverlayHandle` (Task 2).
- Produces: the stack semantics every later task relies on — `composer.overlay(...)` inserts **just above the opener's own position** in the ordered list of surfaces; `close()` removes and re-renders; the top claimed entry is the keyboard claim; every surface strictly below a claim is *inert*: the composer delivers it no keys and no pointer events (withheld at routing — trees are untouched).

- [ ] **Step 1: Write the failing tests**

In `stack.spec.ts`, driven through `render()` roots on the surfaces and `TestBackend.press`-style delivery routed by the composer:
- `a later overlay enters just above its opener` — opener = base surface → the overlay covers all base regions;
- `a child overlay stacks over its parent while a foreign claim stays on top` — host overlay (claim) opened first, plugin overlay opened later from a base region: the plugin overlay is painted UNDER the host's and gets no keys; then a second overlay from *inside* the host's entry stacks over it;
- `closing an overlay reveals the entry below` and returns the claim to it;
- `regions below a claim receive no keys and no pointer events` — a `useInput` in the base root sees nothing while the claim is up; after `close()` it sees keys again.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run packages/compose/src/stack.spec.ts`
Expected: FAIL — `overlay()` either absent or inserting at the top (the lineage rule is what fails).

- [ ] **Step 3: Implement the stack in `Composer.ts`**

An ordered `entries: Surface[]`; `overlay()` splices after the opener's entry; claims are a property of entries (`claim?: boolean`), the active claim = topmost claimed entry; inert = strictly below it. Paint order (Task 3's layers array) and routing (Task 5) both read this one list — do not keep a second ordering anywhere.

- [ ] **Step 4: Run tests and gates**

Run: `npx vitest run packages/compose && npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/compose
git commit -m "feat(compose): overlay stack — lineage insertion, claims, inert by withheld delivery"
```

## Task 5: Input routing — pointer, wheel, backdrop, fall-through, break-glass

**Files:**
- Create: `packages/compose/src/routing.ts`, `packages/compose/src/routing.spec.ts`
- Modify: `packages/compose/src/Composer.ts` (subscribes to `outer.onKey` once; owns routing)

**Interfaces:**
- Consumes: the stack (Task 4); `Surface.origin()`; `Key` shapes from `@flowtty/core` (mouse keys carry cell coordinates and a `count` on wheel runs).
- Produces:

```ts
// packages/compose/src/routing.ts
export interface RouteResult { surface: Surface | null; local: { x: number; y: number }; kind: 'region' | 'backdrop' | 'drop' }
export function routePointer(entries: readonly Surface[], screen: { width: number; height: number }, x: number, y: number): RouteResult;
```

And the composer's delivery contract (its `onKey` handler toward `outer` returns `unknown`, exactly like any subscriber):
keys go to the claim if there is one, else `focused`; a mouse key is first re-mapped to the target surface's local coordinates and handed to that surface's subscribers; **a pointer event on territory that is no region of the top claim routes `kind: 'backdrop'` to the claiming entry** (its handler receives it as a key with `backdrop: true` in the coordinate space of its own region — the app decides whether that dismisses); `kind: 'drop'` for wheel over inert territory. When no surface's subscriber consumed the key, the composer returns falsy to `outer` so the backend's own default fires; a consumed key returns `true` and the default is skipped — the documented fall-through.

Break-glass (options `breakGlass` / `breakGlassMs`, default on): when a chord is consumed twice within the window while a claim is active, the second press **consumes** the key and closes nothing — it releases the claim (the top entry stops claiming; everything below stops being inert). The next Ctrl+C that nobody consumes falls through to the default and exits normally.

- [ ] **Step 1: Write the failing tests**

In `routing.spec.ts`:
- `a click goes to the topmost region under the cursor, in local coordinates` — overlapping entries, the click lands on the upper one at the mapped point;
- `a click on the scrim reaches the claiming overlay as a backdrop event`;
- `a wheel over an inert region is dropped` — no subscriber sees it;
- `a wheel at one region's edge never reaches the neighbour` — the wheel dies at the boundary even if the neighbour scrolls;
- `an unconsumed key returns falsy to outer.onKey` and `a consumed key returns true` (the fall-through the backend acts on);
- `the break-glass chord releases the claim and swallows the chord, the next Ctrl+C falls through`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run packages/compose/src/routing.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `routing.ts` and wire `outer.onKey` in `Composer.ts`**

`routePointer` is pure over the entries list (same order as paint). Translation subtracts the target's `origin()`. The break-glass counter is per-chord state on the composer, reset by the window timer on first press.

- [ ] **Step 4: Run tests and gates**

Run: `npx vitest run packages/compose && npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/compose
git commit -m "feat(compose): input routing — pointer to the topmost region, backdrop events, wheel bounds, fall-through, break-glass"
```
## Task 6: Portals — `PortalTarget` in core/host, `<Portal>` in react

**Files:**
- Create: `packages/core/src/host/portalTarget.ts`, `packages/react/src/components/Portal.tsx`, `packages/react/src/internal/portal-layout.ts`, `packages/react/src/components/Portal.spec.tsx`
- Modify: `packages/react/src/internal/render.ts` (draw pass for portal roots), `packages/react/src/index.ts` (export `Portal`), `packages/core/src/host/index.ts` (export the type)

**Interfaces:**
- Consumes: `Surface` (a `PortalTarget` structurally — `@flowtty/react` never imports `@flowtty/compose`).
- Produces:

```ts
// packages/core/src/host/portalTarget.ts
export interface PortalTarget {
  size(): { width: number; height: number };
  draw(buffer: Buffer): void;
  origin?(): { x: number; y: number };  // screen placement, for pointer mapping
}

// packages/react/src/components/Portal.tsx
export function Portal(props: { target?: PortalTarget; children?: ReactNode }): JSX.Element | null;
```

Semantics: children of `<Portal target={t}>` are laid out against `t.size()` in their **own Yoga root** and painted into `t.draw()` — never into the opener's frame. State, props, context, `useInput` and error boundaries stay in the opener's tree (the `createPortal` shape). **Fallback:** with no `target`, the children render in place in the parent's geometry — today's behaviour, one code path. Mouse support: `render()`'s mouse controller hit-tests portal roots too, mapping through `target.origin?.()`; the composer routes a portal-hosting overlay's pointer events to the opener's surface (Task 5 already routes to `entry.opener`).

- [ ] **Step 1: Write the failing tests**

In `packages/react/src/components/Portal.spec.tsx` (a test-surface `PortalTarget` collecting drawn buffers):
- `portal children paint into the target and not into the opener's frame` — the opener's buffer has no trace of them;
- `a Portal without a target renders in place` — identical bytes to the same tree with no Portal at all (the fallback);
- `the opener's state drives its portaled modal` — a counter in the opener renders inside the portal;
- `a click inside portaled content reaches the opener tree's onClick` — coordinates mapped through the target's origin.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run packages/react/src/components/Portal.spec.tsx`
Expected: FAIL — `Portal` not exported.

- [ ] **Step 3: Implement the portal pass**

`render.ts`'s `draw()` iterates its portal containers after the main `paint`, each with its own `computeLayout`/`paint` against `target.size()` and `target.draw(...)`. A tree with no portals executes one skipped iteration — the single-root fast path is untouched (pin this with the Review Focus test 5 assertion in the spec of the no-target fallback test: same bytes, and `applied` counts unchanged for the same tree). `hitTest` for portals follows the painted order — the composer's entry order decides, portal contents above their target's base.

- [ ] **Step 4: Run tests and gates**

Run: `npx vitest run packages/react packages/compose && npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/host packages/react
git commit -m "feat(react): Portal and PortalTarget — a tree's children painting into another surface"
```

## Task 7: Focus — one tab order across the composed screen

**Files:**
- Create: `packages/compose/src/focus.spec.ts`
- Modify: `packages/compose/src/Composer.ts` (the focus ring), `packages/react/src/components/base/FocusGroup.tsx` only if Step 2's probe demands it (see the fallback option below)

**Interfaces:**
- Consumes: `Composer.focus()`, `Composer.focused` (Task 2); the claim (Task 4); `FocusGroup`'s existing Tab handling.
- Produces: the focus ring = surfaces in entry order (Task 4's one list); Tab that NO subscriber consumed rotates `focused` to the next non-inert surface; a claim confines the ring to its entry (Tab rotates within the claim's tree only); closing an overlay restores `focused` to the opener.

Additive fallback option if (and only if) `FocusGroup` consumes Tab at its bounds today: a `loopFocus?: boolean` prop (default `true` — current behaviour) on `FocusGroup`; set `false` at a tree's edge leaves Tab unconsumed so the composer can rotate. Do not change any default.

- [ ] **Step 1: Write the failing tests**

In `focus.spec.ts`, two roots each with two `TextInput`s in a `FocusGroup`:
- `Tab at one region's edge moves focus to the next region` — the typed text lands in the neighbour's field;
- `a claim confines Tab to its entry` — while an overlay with claim is up, Tab cycles only inside it;
- `an inert region is skipped by the ring`;
- `focus returns to the opener when the overlay closes`.

- [ ] **Step 2: Probe FocusGroup's edge behaviour and run to see what fails**

Run: `npx vitest run packages/compose/src/focus.spec.ts`
Expected: FAIL at the "moves focus to the next region" case. Inspect whether the key reached the composer unconsumed; apply the `loopFocus` fallback only if it did not.

- [ ] **Step 3: Implement the ring in `Composer.ts` (+ the fallback prop if needed)**

- [ ] **Step 4: Run tests and gates**

Run: `npx vitest run && npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/compose packages/react
git commit -m "feat(compose): focus ring across regions — Tab stitches trees, claims confine it"
```

## Task 8: Selection and copy over the composed screen

**Files:**
- Create: `packages/compose/src/selection.spec.ts`
- Modify: `packages/compose/src/Composer.ts` (a composer-level selection over the composed buffer), `packages/core/src/backend.ts` + `packages/react/src/internal/render.ts` (the additive `captureScopes` hook)

**Interfaces:**
- Consumes: `composeBuffers` (Task 3), the scope rects a tree already computes (`selectionScope` / `selectable: false` in `packages/core/src/host/hitTest.ts`).
- Produces:

```ts
// additive, optional — on the Backend contract's docs page alongside the rest
interface Backend { /* …existing… */
  /** After each paint, the tree's scope rects in frame coordinates: regions a
   *  drag starting inside them must not leave. The composer collects these per
   *  surface; single-root backends simply never see the call. */
  captureScopes?(scopes: Rect[]): void;
}
```

Surfaces' roots are mounted with `render(..., { selection: false })` — **the composer owns selection from here** (one engine over the composed buffer; `useApp().select*` on a root stays as-is inside a region). Copy-on-select goes through the outer backend's `copy`, one write per screen, firing `onCopy` as documented.

- [ ] **Step 1: Write the failing tests**

In `selection.spec.ts`:
- `a drag started inside a scope copies only the scope` — the log inside a portaled modal copies without the surrounding chrome;
- `a drag started outside every scope copies the composed screen in visual order` — left zone and right zone read as the screen looks, line by line;
- `an overlay's painted cells are part of the copy` — what is painted is what is copied;
- `a drag cannot leak out of a scope across a region edge`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run packages/compose/src/selection.spec.ts`
Expected: FAIL — `captureScopes` not called, composer selection absent.

- [ ] **Step 3: Implement `captureScopes` (additive) and the composer's drag-selection**

`render.ts` calls `backend.captureScopes?.(selectionScopeRects)` after paint — an optional call no existing backend receives. The composer keeps per-surface scope rects translated by `origin()`, starts drags by `routePointer`, confines by the scope the drag started in, and excerpts text from the composed buffer.

- [ ] **Step 4: Run tests and gates**

Run: `npx vitest run && npm test && npm run typecheck`
Expected: PASS — the single-root suites unedited and green (the hook is invisible to them).

- [ ] **Step 5: Commit**

```bash
git add packages/core packages/react packages/compose
git commit -m "feat(compose): selection and copy over the composed screen, scope-confined"
```
## Task 9: The mini simulator — the worked case, end to end

**Files:**
- Create: `packages/examples/src/compose-simulator.tsx`, `packages/compose/src/integration.spec.ts`
- Modify: `packages/examples/package.json` (script `compose-simulator`), root `package.json` (script `compose-simulator` mirroring `articles-tui`)

**Interfaces:**
- Consumes: everything above; `TtyBackend` only in the app entry (`tsx` runs it), `TestBackend` in the integration spec.
- Produces: the dogfood app of the Spec's "worked case", and the end-to-end assertions that pin it.

The scene (the app and the spec play the same one):
- the screen split in half: a left root (a small board with a scrollable list and a `Select` at the region's bottom edge — the pagination case), a right root (a chat with a field);
- a toast region (`fit`, upper-right, no claim) accumulating pushed toasts every few seconds — its own root, sent from a timer, outliving nothing;
- a centered modal over a scrim, opened from the left root's tree via `<Portal target={overlay}>` (claim on, backdrop click dismisses), with a field and a submit that shows the opener's state was the modal's owner;
- Tab across regions, wheel over the left list only, break-glass advertised in the footer.

- [ ] **Step 1: Write the failing integration spec**

In `packages/compose/src/integration.spec.ts`, driving the same scene through `TestBackend`:
- `the worked case composes: two zones, a toast corner, a modal with scrim`;
- `the modal's backdrop click closes it and un-inerts the zones`;
- `the modal was opened from the left tree — its submit reads the left root's state`;
- `wheel over the left list scrolls it and leaves the right zone still`;
- `the break-glass chord releases the modal's claim without exiting`.

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run packages/compose/src/integration.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the scene once as data + the two hosts**

Factor the scene as a component set used by BOTH the spec (over `TestBackend`) and `compose-simulator.tsx` (over `TtyBackend`) — the app is thin glue. `tsx` note: `.tsx` files import React explicitly (classic JSX at runtime).

- [ ] **Step 4: Run the spec, then the simulator by hand**

Run: `npx vitest run packages/compose/src/integration.spec.ts && npm run compose-simulator`
Expected: spec PASS; the simulator shows the worked case in a real terminal — split zones, toasts dropping into the corner, a modal dimming both zones, Tab crossing the split.

- [ ] **Step 5: Commit**

```bash
git add packages/examples packages/compose
git commit -m "feat(examples): compose-simulator — the worked case as dogfood"
```

## Task 10: Docs and the delivery mechanism

**Files:**
- Create: `docs/composing.md`
- Modify: `README.md` (link), `docs/writing-a-backend.md` (`captureScopes` in the contract listing), `docs/app.md` (frame-stats paragraph: counters are process-wide across roots this milestone), `scripts/publish.mjs` (the delivery mode)

**Interfaces:**
- Consumes: Task 1's verdict.
- Produces: published artefacts of whichever delivery Task 1 chose.

`docs/composing.md` states the vocabulary (region, layer, portal, input rules, inert, scrim), the two input axes, the stack's lineage rule, the fall-through for Ctrl+C / Ctrl+Z and the break-glass, and the app-level examples (modal / toast / dropdown) — words the framework never learns. Reference material goes on this page, not the README.

Publishing (`scripts/publish.mjs`): per Task 1's verdict,
- **goal (`@flowtty/compose`)**: nothing to transform — the package rides the normal alpha line, published in lockstep with `core` first;
- **fallback (`@flowtty/*-compose`)**: a compose mode that appends `-compose` to every published `name` and every internal `@flowtty/*` dependency (names already ending in `-compose` — the compose package itself — are left alone), takes the mirrored `1.0.0-alpha.N`, and is invokable as `npm run release:publish -- --compose`. Migration back is the same transform reversed. In both cases the publish runs only through the script — `exports` flipping included — and the probe process runs on one name set with no aliases.

- [ ] **Step 1: Write the docs page and the contract additions**

Per the Files list; the `captureScopes` entry reads like its neighbours in `docs/writing-a-backend.md` (one paragraph, the degradation story: "single-root backends never see the call").

- [ ] **Step 2: Implement the publish mode and verify the transform dry-run**

Run: `node scripts/publish.mjs --dry-run --compose` (add `--dry-run` if absent: print the name/version map and exit before any write)
Expected: names and internal deps as the verdict demands; no `exports` mutation left behind.

- [ ] **Step 3: Run the gates one last time**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add docs README.md scripts/publish.mjs
git commit -m "docs(compose): composing roots — vocabulary, rules, and the release mode"
```

## Out of scope (restated, so no task silently grows)

- The flow-assist probe branch — its own plan once this is green.
- `DialogHost` migration onto the portal seam (the same-buffer fallback exists for it).
- Inline mode / per-root `printStatic`; `bell`/`notify`/`copy` merely forward in call order.
- Word/line double-click selection over the composed screen (drag-selection only); per-root `useApp().selectWord` etc. stay inside their regions.
- `FrameStats` per-root counters — the counts stay process-wide this milestone (documented in `docs/app.md` by Task 10).

