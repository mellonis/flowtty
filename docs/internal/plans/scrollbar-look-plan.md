# Scrollbar Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `<ScrollBox scrollbar>` / `<ScrollList scrollbar>` accept `boolean | { thumb?, track?, thumbDim?, trackDim? }`, and the default bar ships the chosen look: a dimmed `█` thumb over a dimmed `│` track.

**Architecture:** One change in `packages/react/src/components/ScrollBox.tsx`: a `ScrollbarLook` type, a module-private `resolveLook` that merges a partial look over `DEFAULT_LOOK` and vetoes glyphs that are not one narrow cell, and the existing `Scrollbar` painting those glyphs with those dim flags. `ScrollList` spreads the prop already, so it passes through untouched; the prop's public type is re-exported from `@flowtty/react`.

**Tech Stack:** TypeScript, React 19, vitest, TestBackend (`@flowtty/core/testing`).

**Spec:** `docs/internal/plans/scrollbar-look.md`

## Global Constraints

- One narrow cell per glyph: a glyph is clipped to its first grapheme and painted only when `clusterWidth(cluster) === 1`, otherwise the default glyph is used (spec: Decisions).
- Default glyphs stay `█` / `│` — only brightness changes. Every existing character-frame test must stay green unmodified.
- The bar stays one absolute column of single-cell `Text` in the `paddingRight` column; no new state, no additional renders (spec: Anti-goals).
- Color/inverse and a render slot are out of scope (spec: Non-goals).
- Exported declarations carry explicit types (the build transpiles each file with oxc, no checker); keep `cellGlyph` / `resolveLook` / `Scrollbar` module-private. Code comments in English.
- Correctness gates: `npm test` and `npm run typecheck`; the final task additionally runs `npm run build` (the exported type must survive `dts: oxc`).

## Review Focus

- A partial look object fills missing fields from the defaults — never paints a blank glyph or an undimmed track by accident. Pinned by Task 1 test "a partial look fills the rest from the defaults".
- A wide (`日`) or multi-cluster glyph never reaches the buffer: it would break the one-column geometry the padding column, selection and hit-testing are built around. Pinned by Task 1 test "a glyph that is not one narrow cell falls back…".
- The dim flags touch only the bar's two cells — a content row's style must stay empty. Pinned by the content-cell assertion in Task 1 test "the look object sets the glyphs and each dim flag".
- `scrollbar={true}` and bare `scrollbar` are the same look; a truthy object never draws a bar differently from its resolved form. Pinned by Task 1 tests "the default bar is a dimmed thumb over a dimmed track" and "scrollbar={true} is the default look".
- Existing apps keep their glyphs through the default change (dim only). Pinned by the untouched character assertions in `ScrollBox.spec.tsx` and `ScrollList.spec.tsx`, which the full run in Task 3 executes.

---

### Task 1: `ScrollbarLook` on `ScrollBox`

**Files:**
- Modify: `packages/react/src/components/ScrollBox.tsx` (prop block at 45-46; destructure at 61-63; `showBar` at 157; render at 183; `Scrollbar` at 190-203; new type/helpers above the component)
- Modify: `packages/react/src/index.ts:83`
- Test: `packages/react/src/components/ScrollBox.spec.tsx`

**Interfaces:**
- Consumes: `graphemes(text: string): string[]` and `clusterWidth(cluster: string): 0 | 1 | 2` from `@flowtty/core` (value imports, next to the file's existing `import type` from the same package).
- Produces (public, re-exported from `@flowtty/react`): `export interface ScrollbarLook { thumb?: string; track?: string; thumbDim?: boolean; trackDim?: boolean }` and `scrollbar?: boolean | ScrollbarLook` on `ScrollBoxProps`.
- Produces (module-private): `DEFAULT_LOOK: Required<ScrollbarLook> = { thumb: '█', track: '│', thumbDim: true, trackDim: true }`; `cellGlyph(glyph: string | undefined, fallback: string): string`; `resolveLook(spec: boolean | ScrollbarLook): Required<ScrollbarLook>`; `Scrollbar({ metrics, look }: { metrics: ScrollMetrics; look: Required<ScrollbarLook> })`.

- [ ] **Step 1: Write the failing tests**

Append to the `ScrollBox` describe block in `packages/react/src/components/ScrollBox.spec.tsx`, after the existing scrollbar tests (they use the same fixture: 8×4 mount, bar column at x=7, two thumb rows over two track rows):

```tsx
test('the default bar is a dimmed thumb over a dimmed track', async () => {
  const { backend, frame, unmount } = await mount(<ScrollBox height={4} scrollbar><Rows items={lines(8)} /></ScrollBox>, 8, 4);
  expect(await frame()).toEqual(['row 0  █', 'row 1  █', 'row 2  │', 'row 3  │']);
  expect([0, 1, 2, 3].map((y) => backend.lastBuffer!.get(7, y).style.dim ?? false))
    .toEqual([true, true, true, true]);
  unmount();
});

test('the look object sets the glyphs and each dim flag', async () => {
  const { backend, frame, unmount } = await mount(
    <ScrollBox height={4} scrollbar={{ thumb: '▐', track: '·', thumbDim: false, trackDim: false }}>
      <Rows items={lines(8)} />
    </ScrollBox>, 8, 4,
  );
  expect(await frame()).toEqual(['row 0  ▐', 'row 1  ▐', 'row 2  ·', 'row 3  ·']);
  expect([0, 1, 2, 3].map((y) => backend.lastBuffer!.get(7, y).style.dim ?? false))
    .toEqual([false, false, false, false]);
  expect(backend.lastBuffer!.get(0, 0).style.dim).toBeUndefined(); // content stays unstyled
  unmount();
});

test('a partial look fills the rest from the defaults', async () => {
  const { backend, frame, unmount } = await mount(<ScrollBox height={4} scrollbar={{ thumb: '▒' }}><Rows items={lines(8)} /></ScrollBox>, 8, 4);
  expect(await frame()).toEqual(['row 0  ▒', 'row 1  ▒', 'row 2  │', 'row 3  │']);
  expect([0, 1, 2, 3].map((y) => backend.lastBuffer!.get(7, y).style.dim ?? false))
    .toEqual([true, true, true, true]);
  unmount();
});

test('a glyph that is not one narrow cell falls back; a longer string clips to its first cluster', async () => {
  const wide = await mount(<ScrollBox height={4} scrollbar={{ thumb: '日', track: '' }}><Rows items={lines(8)} /></ScrollBox>, 8, 4);
  expect(await wide.frame()).toEqual(['row 0  █', 'row 1  █', 'row 2  │', 'row 3  │']);
  wide.unmount();

  const clipped = await mount(<ScrollBox height={4} scrollbar={{ track: 'ab' }}><Rows items={lines(8)} /></ScrollBox>, 8, 4);
  expect(await clipped.frame()).toEqual(['row 0  █', 'row 1  █', 'row 2  a', 'row 3  a']);
  clipped.unmount();
});

test('scrollbar={true} is the default look', async () => {
  const { backend, frame, unmount } = await mount(<ScrollBox height={4} scrollbar={true}><Rows items={lines(8)} /></ScrollBox>, 8, 4);
  expect(await frame()).toEqual(['row 0  █', 'row 1  █', 'row 2  │', 'row 3  │']);
  expect(backend.lastBuffer!.get(7, 0).style.dim).toBe(true);
  unmount();
});
```

- [ ] **Step 2: Run the tests and verify they fail**

Run: `npx vitest run packages/react/src/components/ScrollBox.spec.tsx`
Expected: FAIL — the frames still show the hard-coded glyphs and a bright thumb (the type mismatch on `scrollbar` surfaces only at `npm run typecheck`, in Task 3).

- [ ] **Step 3: Implement the look in `packages/react/src/components/ScrollBox.tsx`**

Add `import { clusterWidth, graphemes } from '@flowtty/core';` beside the existing type import. Above `ScrollBoxProps`, add the public type and the module-private helpers, with these signatures:

```ts
export interface ScrollbarLook {
  thumb?: string;
  track?: string;
  thumbDim?: boolean;
  trackDim?: boolean;
}

const DEFAULT_LOOK: Required<ScrollbarLook> = { thumb: '█', track: '│', thumbDim: true, trackDim: true };

function cellGlyph(glyph: string | undefined, fallback: string): string {
  const cluster = glyph === undefined ? undefined : graphemes(glyph)[0];
  return cluster !== undefined && clusterWidth(cluster) === 1 ? cluster : fallback;
}

function resolveLook(spec: boolean | ScrollbarLook): Required<ScrollbarLook> {
  const look = typeof spec === 'object' ? spec : {};
  return {
    thumb: cellGlyph(look.thumb, DEFAULT_LOOK.thumb),
    track: cellGlyph(look.track, DEFAULT_LOOK.track),
    thumbDim: look.thumbDim ?? DEFAULT_LOOK.thumbDim,
    trackDim: look.trackDim ?? DEFAULT_LOOK.trackDim,
  };
}
```

Then: the prop becomes `scrollbar?: boolean | ScrollbarLook;` (extend its doc comment: default look, and the object's four fields). In the component body, `const look = scrollbar ? resolveLook(scrollbar) : null;` and `const showBar = look !== null && barMetrics !== null && barMetrics.maxScrollTop > 0;` (the existing `if (scrollbar) setBarMetrics(...)` calls are unchanged — the truthiness is the same). The bar's render slot narrows explicitly:

```tsx
{look !== null && barMetrics !== null && barMetrics.maxScrollTop > 0
  ? <Scrollbar metrics={barMetrics} look={look} />
  : null}
```

`Scrollbar` takes `look: Required<ScrollbarLook>` and paints `on ? <Text key={i} dim={look.thumbDim}>{look.thumb}</Text> : <Text key={i} dim={look.trackDim}>{look.track}</Text>` — thumb math and the absolute one-column `Box` are untouched.

In `packages/react/src/index.ts:83`, extend the export: `type ScrollbarLook` alongside `type ScrollBoxProps`.

- [ ] **Step 4: Run the tests and verify they pass**

Run: `npx vitest run packages/react/src/components/ScrollBox.spec.tsx packages/react/src/components/ScrollList.spec.tsx`
Expected: PASS — the five new tests and every existing scrollbar test.

- [ ] **Step 5: Commit**

```bash
git add packages/react/src/components/ScrollBox.tsx packages/react/src/components/ScrollBox.spec.tsx packages/react/src/index.ts
git commit -m "feat(react): scrollbar look — glyphs and dim, dimmed default thumb"
```

### Task 2: The look through `ScrollList`

**Files:**
- Modify (only if the test demands it): `packages/react/src/components/ScrollList.tsx`
- Test: `packages/react/src/components/ScrollList.spec.tsx`

**Interfaces:**
- Consumes: Task 1's `scrollbar?: boolean | ScrollbarLook` (already flows through `...scrollBoxProps`). Produces nothing new.

- [ ] **Step 1: Write the failing test**

Append next to the existing scrollbar tests in `packages/react/src/components/ScrollList.spec.tsx` (same fixture: `row = (t: string) => <Text>{t}</Text>`, 8×4 mount, bar column at x=7):

```tsx
test('the look object reaches the bar through ScrollList', async () => {
  const { backend, frame, unmount } = await mount(
    <ScrollList height={4} scrollbar={{ thumb: '▐', thumbDim: false }} items={lines(8)} renderItem={row} />, 8, 4,
  );
  expect(await frame()).toEqual(['row 0  ▐', 'row 1  ▐', 'row 2  │', 'row 3  │']);
  expect(backend.lastBuffer!.get(7, 0).style.dim ?? false).toBe(false); // thumb, per the look
  expect(backend.lastBuffer!.get(7, 2).style.dim).toBe(true); // track, default dim
  unmount();
});
```

- [ ] **Step 2: Run the test and verify it fails or exposes a forwarding gap**

Run: `npx vitest run packages/react/src/components/ScrollList.spec.tsx`
Expected: PASS already (the props spread it) — if it fails, `scrollbar` got filtered from `...scrollBoxProps` and must be passed through in `ScrollList.tsx`; do not otherwise change the file.

- [ ] **Step 3: Commit**

```bash
git add packages/react/src/components/ScrollList.spec.tsx
git commit -m "test(react): the scrollbar look reaches the bar through ScrollList"
```

### Task 3: Docs, changelog, gates

**Files:**
- Modify: `docs/layout.md:245`
- Modify: `CHANGELOG.md`

**Interfaces:**
- Consumes: Task 1's public surface. Produces nothing code calls.

- [ ] **Step 1: `docs/layout.md`**

Replace the `scrollbar` row of the ScrollBox prop table (line 245) with one that says: draw a thumb in the right-hand column while the content overflows; `true` (or the bare prop) is the default bar — a dimmed `█` thumb over a dimmed `│` track; `{ thumb?, track?, thumbDim?, trackDim? }` changes the glyphs and each one's brightness; one narrow cell per glyph — a wide or multi-cluster glyph falls back to the default. Match the table's sentence style.

- [ ] **Step 2: `CHANGELOG.md`**

Insert a `## Unreleased` section between the intro and `## 1.0.0-alpha.45`, Keep a Changelog style, with:
- `### Added` — `scrollbar` on `<ScrollBox>` / `<ScrollList>` takes a look object: the thumb and track glyphs (`thumb`, `track`) and each one's brightness (`thumbDim`, `trackDim`); a glyph must be one narrow cell or it falls back to the default.
- `### Changed` — the default scrollbar thumb is dimmed, matching its track (the bar as shipped was a bright `█`).

- [ ] **Step 3: Run the gates**

Run: `npm test && npm run typecheck && npm run build`
Expected: all suites PASS, `tsc --noEmit` clean, every package builds (`dts: oxc` accepts the exported `ScrollbarLook`).

- [ ] **Step 4: Commit**

```bash
git add docs/layout.md CHANGELOG.md
git commit -m "docs: scrollbar look — layout.md prop row + changelog"
```
