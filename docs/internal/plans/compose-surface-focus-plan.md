# Compose Surface Focus Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a tree inside a composing surface know when the composer's keyboard focus leaves it, so focused fields drop their caret and app chrome can show the active surface.

**Architecture:** An additive `Backend` seam (`isFocused()` / `onFocusChange()`), implemented by `ComposerSurface` from one keyboard-target resolver shared with delivery; `render()` mirrors it into a `SurfaceFocusContext`; `useFocus` ANDs it in; `useSurfaceFocus()` exposes it for app chrome. The simulator tints its active zone's title band.

**Tech Stack:** TypeScript, React, vitest, npm workspaces.

**Spec:** `docs/internal/plans/compose-surface-focus.md`

## Global Constraints

- The single-root path is byte-for-byte unchanged: the context provider is added only when a backend implements BOTH new members; ordinary backends never see a call.
- Everything is additive: no required `Backend` member, no change to `composer.focused` or `FocusGroup.isActive`.
- Every exported declaration keeps an explicit return type or `const` annotation (oxc `.d.ts`).
- Published docs (`docs/*.md`) cite only `docs/*.md`, never `docs/internal/`; no issue numbers or hosting URLs; English.
- CHANGELOG: the user-visible entry lands under `Unreleased` in the same commit as the adapter task.
- Scoped gates per task: `npx vitest run <file>` + `npm run typecheck`. One full `npm test` at the end (shared core/react paths are touched).

## Review Focus

1. **Teardown notifications** — a disposed surface must not fire, throw, or resurrect when focus moves away from or through it.
2. **Same-target moves** — focus moving from a base region to a portaled overlay opened from it must fire no blur/focus pair.
3. **Half a seam** — a backend with `isFocused` but no `onFocusChange` (or the reverse) is treated as ordinary: no provider, no behavior change.
4. **Explicit override** — an app's explicit `isFocused` prop stays absolute even on a blurred surface (the inactive-background-group pattern).
5. **Claim transitions** — a claimed overlay with its own render root owns the keyboard while `composer.focused` names another surface; release restores, old surface first.

---

## File Structure

- `packages/core/src/backend.ts` — the two optional members, documented beside their neighbours.
- `packages/compose/src/Composer.ts` — `ComposerImpl.keyboardTarget()` / `updateKeyboardFocus()` / `setFocusedEntry()`, `ComposerSurface.isFocused()` / `onFocusChange()` / `notifyFocusChange()`.
- `packages/compose/src/focus.spec.ts` — the seam's pins.
- `packages/react/src/context/surfaceFocusContext.ts` — the context (default `true`).
- `packages/react/src/internal/surfaceFocus.ts` — the provider that subscribes to the backend.
- `packages/react/src/hooks/useSurfaceFocus.ts` — the public hook.
- `packages/react/src/hooks/useFocus.ts` — AND the surface answer into `isFocused`.
- `packages/react/src/internal/render.ts` — wrap the tree when both members exist.
- `packages/react/src/internal/surfaceFocus.spec.tsx` — the adapter's pins.
- `packages/react/src/index.ts` — export `useSurfaceFocus`.
- `packages/examples/compose-simulator/scene.tsx` — the title band and the modal cleanup.
- `packages/examples/compose-simulator/scene.spec.tsx` — the simulator's pins.
- `docs/writing-a-backend.md`, `docs/composing.md`, `docs/input.md`, `docs/internal/plans/separate-roots.md`, `CHANGELOG.md` — the contract and the story.

---

### Task 1: The focus seam in core and the composer

**Files:**
- Modify: `packages/core/src/backend.ts` (after `attachRenderer`)
- Modify: `packages/compose/src/Composer.ts`
- Test: `packages/compose/src/focus.spec.ts` (new `describe('surface focus')`)

**Interfaces:**
- Consumes: the existing `Entry`, `focusedEntry`, `activeClaimIndex()`, `detach()`, `advanceFocus()`, `overlay()`, `dispose()`.
- Produces:
  - `Backend.isFocused?(): boolean`
  - `Backend.onFocusChange?(handler: () => void): () => void`
  - `ComposerImpl.keyboardTarget(): ComposerSurface | null` (internal)
  - `ComposerImpl.updateKeyboardFocus(): void`, `ComposerImpl.setFocusedEntry(entry: Entry | null): void` (internal)
  - `ComposerSurface.isFocused(): boolean`, `ComposerSurface.onFocusChange(handler: () => void): () => void` (public via `Surface`)

- [ ] **Step 1: Write the failing tests** in `packages/compose/src/focus.spec.ts` (reuse the file's `rect` helper, its `OneField` render helper and its imports; add `Text`/`useInput` for `Trap`). Each test builds its own two surfaces and its own `heard` bookkeeping:

```tsx
describe('surface focus', () => {
  test('a surface reports the keyboard focus; the old surface hears the blur first', () => {
    const outer = new TestBackend(40, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: rect(0, 20) });
    const right = composer.surface({ size: rect(20, 20) });
    const heard: string[] = [];
    left.onFocusChange(() => heard.push('left'));
    right.onFocusChange(() => heard.push('right'));
    expect(left.isFocused()).toBe(true);
    expect(right.isFocused()).toBe(false);
    composer.focus(right);
    expect(left.isFocused()).toBe(false);
    expect(right.isFocused()).toBe(true);
    expect(heard).toEqual(['left', 'right']);
    composer.focus(right);
    expect(heard).toEqual(['left', 'right']); // a no-op fires nothing
  });

  test('a portaled overlay focuses the tree that owns it, not the overlay', () => {
    // fresh composer: left + right as above, `heard` subscribed on both
    // no render root attached to the overlay: its content is the opener's tree,
    // and the keyboard answer must not move
    const overlay = composer.overlay({ opener: left, size: rect(0, 20) });
    composer.focus(overlay);
    expect(composer.focused).toBe(left);
    expect(left.isFocused()).toBe(true);
    expect(heard).toEqual([]);
  });

  test('a claimed overlay with its own render root owns the keyboard', async () => {
    function Trap() {
      useInput((key) => key.ctrl === true && key.name === 'c');
      return createElement(Text, null, 'trap');
    }
    // fresh composer: left + right as above
    const overlay = composer.overlay({ opener: left, claim: true, size: rect(0, 20) });
    await render(createElement(Trap), overlay); // attachRenderer makes the surface the input target
    expect(overlay.isFocused()).toBe(true);   // the claim holds the keys...
    expect(composer.focused).toBe(left);      // ...though the focused entry did not move
    outer.press({ name: 'c', ctrl: true });
    outer.press({ name: 'c', ctrl: true });   // break-glass releases
    expect(overlay.isFocused()).toBe(false);
    expect(right.isFocused()).toBe(true);     // the entry below (the last base) took the keyboard
  });

  test('the tab ring flips the surfaces', async () => {
    // fresh composer: render OneField into left and right (one focusable each,
    // so Tab reaches the ring)
    outer.press({ name: 'tab' });
    expect(right.isFocused()).toBe(true);
    expect(left.isFocused()).toBe(false);
  });

  test('a disposed surface goes quiet; its neighbour takes the keyboard', () => {
    // fresh composer: subscribe `heard` on both, focus(right) first, then dispose right
    expect(right.isFocused()).toBe(false);
    expect(left.isFocused()).toBe(true);
    expect(heard).toEqual(['left', 'right', 'left']); // the dead one never heard its own blur
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run packages/compose/src/focus.spec.ts`
Expected: FAIL — `surface.isFocused is not a function`.

- [ ] **Step 3: Implement the seam**

In `packages/core/src/backend.ts`, after `attachRenderer`, add `isFocused?(): boolean` ("whether keyboard focus reaches this backend's tree right now") and `onFocusChange?(handler: () => void): () => void` ("called after that answer flips; ordinary backends omit both").

In `packages/compose/src/Composer.ts`:

```ts
/** The surface a key would be delivered to right now — the active claim's
 *  input target while a claim is up, else the focused entry's. */
keyboardTarget(): ComposerSurface | null

private updateKeyboardFocus(): void   // old.first notification, only on change
private setFocusedEntry(entry: Entry | null): void  // assign, then update
private lastKeyboardTarget: ComposerSurface | null = null
```

Convert every `this.focusedEntry = …` write to `setFocusedEntry(…)` (first surface, `focus()`, removal, break-glass focus-below, the tab ring), except `dispose()`, which sets it to `null` directly and clears `lastKeyboardTarget` — the surfaces are being disposed in the same breath and must stay silent. Add an unconditional `updateKeyboardFocus()` after the splice in `overlay()` (a new claim owns the keyboard), after `entry.claim = false` in the break-glass branch, and after the splice in `detach()` (a removed claim changes the answer without a focus move).

`ComposerSurface` implements the members: a `focusHandlers` set; `isFocused()` is `this.alive && this.composer.keyboardTarget() === this`; `notifyFocusChange()` returns early when not alive and iterates a snapshot; `onFocusChange()` on a dead surface returns a no-op. `dispose()` clears `focusHandlers` before `composer.detach(this)`.

- [ ] **Step 4: Run to verify passing**

Run: `npx vitest run packages/compose/src/focus.spec.ts packages/compose/src/routing.spec.ts packages/compose/src/stack.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/backend.ts packages/compose/src/Composer.ts packages/compose/src/focus.spec.ts
git commit -m "feat(compose): a surface reports the keyboard focus the composer routes to it"
```

---

### Task 2: The adapter — surface focus in the tree

**Files:**
- Create: `packages/react/src/context/surfaceFocusContext.ts`
- Create: `packages/react/src/internal/surfaceFocus.ts`
- Create: `packages/react/src/hooks/useSurfaceFocus.ts`
- Create: `packages/react/src/internal/surfaceFocus.spec.tsx`
- Modify: `packages/react/src/hooks/useFocus.ts`
- Modify: `packages/react/src/internal/render.ts`
- Modify: `packages/react/src/index.ts`
- Modify: `CHANGELOG.md` (`Unreleased` → `Added`)

**Interfaces:**
- Consumes: `Backend.isFocused` / `Backend.onFocusChange` from Task 1.
- Produces:
  - `SurfaceFocusContext: Context<boolean>` (default `true`)
  - `SurfaceFocusProvider({ backend, children })`
  - `useSurfaceFocus(): boolean`
  - `useFocus().isFocused` = group focus AND surface focus

- [ ] **Step 1: Write the failing tests** in `packages/react/src/internal/surfaceFocus.spec.tsx`:

```tsx
class FocusableTestBackend extends TestBackend {
  private focused = true;
  private readonly focusHandlers = new Set<() => void>();
  isFocused(): boolean { return this.focused; }
  onFocusChange(handler: () => void): () => void {
    this.focusHandlers.add(handler);
    return () => { this.focusHandlers.delete(handler); };
  }
  setFocused(next: boolean): void {
    if (next === this.focused) return;
    this.focused = next;
    for (const handler of [...this.focusHandlers]) handler();
  }
}
// class HalfBackend extends TestBackend { isFocused(): boolean { return false; } }

const inverseAt = (buffer: Buffer, x: number, y = 0): boolean => buffer.get(x, y).style.inverse === true;

test('a field loses its caret when its surface loses the keyboard', async () => {
  const backend = new FocusableTestBackend(10, 2);
  await render(<TextInput value="ab" />, backend);
  await flush();
  expect(inverseAt(backend.lastBuffer!, 2)).toBe(true);   // caret after 'ab'
  backend.setFocused(false);
  await flush();
  expect(backend.lastFrame).toContain('ab');
  expect(inverseAt(backend.lastBuffer!, 2)).toBe(false);
  backend.setFocused(true);
  await flush();
  expect(inverseAt(backend.lastBuffer!, 2)).toBe(true);
});

test('useSurfaceFocus gives app chrome the same answer', async () => {
  // a probe: <Text>{useSurfaceFocus() ? 'keys' : 'quiet'}</Text>
  // mount focused → 'keys'; setFocused(false) → 'quiet'; back → 'keys'
});

test('an explicit isFocused override stays absolute on a blurred surface', async () => {
  // <TextInput value="ab" isFocused /> over a backend already setFocused(false)
  // → the caret is still there
});

test('a backend with only isFocused is treated as ordinary', async () => {
  // HalfBackend never blurs: the provider is not installed and the caret stays
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run packages/react/src/internal/surfaceFocus.spec.tsx`
Expected: FAIL — the caret does not move / `useSurfaceFocus` is not exported.

- [ ] **Step 3: Implement**

`surfaceFocusContext.ts`: `export const SurfaceFocusContext: Context<boolean> = createContext(true);` with a doc comment ("a backend that does not report focus leaves this true — every single-root app").

`internal/surfaceFocus.ts`: `SurfaceFocusProvider({ backend, children })` — `useState(() => backend.isFocused())`, and an effect that re-reads `isFocused()` then subscribes through `onFocusChange` (`setFocused(backend.isFocused())`), returning the unsubscribe; renders `SurfaceFocusContext.Provider` around `children`.

`render.ts`: after `element`, build `const elementWithFocus = backend.isFocused !== undefined && backend.onFocusChange !== undefined ? createElement(SurfaceFocusProvider, { backend: backend as FocusableBackend }, element) : element;` and use it where `element` started the tree (both the `onKey` and no-`onKey` branches).

`useFocus.ts`: `const surfaceFocused = useContext(SurfaceFocusContext);` and `const isFocused = surfaceFocused && group.isFocused(id);`; update the `UseFocusResult` doc line.

`index.ts`: `export { useSurfaceFocus } from './hooks/useSurfaceFocus.js';`.

`CHANGELOG.md`, under `Unreleased` → `Added`:

```md
- **A surface reports its keyboard focus.** `Backend.isFocused()` and
  `Backend.onFocusChange()` let a composing layer tell a tree that the
  keyboard left it: inside the tree `useFocus()` — and therefore every
  component's focused look — follows the surface, and `useSurfaceFocus()`
  gives chrome the same answer (the simulator tints its active zone's
  title). Ordinary backends omit both and never see a call.
```

- [ ] **Step 4: Run to verify passing**

Run: `npx vitest run packages/react/src/internal/surfaceFocus.spec.tsx packages/react/src/components/TextInput.spec.tsx packages/react/src/components/focus.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/react/src/context/surfaceFocusContext.ts packages/react/src/internal/surfaceFocus.ts \
  packages/react/src/hooks/useSurfaceFocus.ts packages/react/src/hooks/useFocus.ts \
  packages/react/src/internal/render.ts packages/react/src/index.ts \
  packages/react/src/internal/surfaceFocus.spec.tsx CHANGELOG.md
git commit -m "feat(react): a tree's focus follows the surface that holds the keyboard"
```

---

### Task 3: The simulator — the active zone's band

**Files:**
- Modify: `packages/examples/compose-simulator/scene.tsx`
- Test: `packages/examples/compose-simulator/scene.spec.tsx`

**Interfaces:**
- Consumes: `useSurfaceFocus()` from `@flowtty/react` (Task 2).
- Produces: no new API; the scene's look.

- [ ] **Step 1: Write the failing test** in `scene.spec.tsx` (add a rect-scoped inverse scan helper):

```tsx
test('the keyboard focus moves the title band and the caret with Tab', async () => {
  const h = await mount();
  try {
    // The left region holds the keyboard at mount: its title carries the band,
    // the right field draws no caret yet.
    expect(h.outer.lastBuffer!.get(0, 0).style.bg).toBe('blue');
    expect(h.outer.lastBuffer!.get(RIGHT.left, 0).style.bg).toBeUndefined();
    expect(regionHasInverse(h.outer.lastBuffer!, RIGHT)).toBe(false);

    h.outer.press({ name: 'tab' });
    await flush();

    expect(h.outer.lastBuffer!.get(0, 0).style.bg).toBeUndefined();
    expect(h.outer.lastBuffer!.get(RIGHT.left, 0).style.bg).toBe('blue');
    expect(regionHasInverse(h.outer.lastBuffer!, RIGHT)).toBe(true);
  } finally {
    h.sim.dispose();
  }
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run packages/examples/compose-simulator/scene.spec.tsx`
Expected: FAIL — no band, the right caret is already there.

- [ ] **Step 3: Implement**

In `scene.tsx`: `const focused = useSurfaceFocus();` in `LeftZone` and `RightZone`; give each title row `backgroundColor={focused ? 'blue' : undefined}` and its two `<Text>`s `color={focused ? 'white' : undefined}`. Remove the hardcoded `isFocused` from the modal's `<TextInput>` (its `FocusGroup` auto-focuses it; the left tree holds the keyboard under the claim). Keep the `Select`'s `isFocused={modal === null ? undefined : false}` — a background-group decision, not a surface one.

- [ ] **Step 4: Run to verify passing**

Run: `npx vitest run packages/examples/compose-simulator/scene.spec.tsx`
Expected: PASS (all 8 tests; the modal hints and break-glass pins included).

- [ ] **Step 5: Commit**

```bash
git add packages/examples/compose-simulator
git commit -m "feat(examples): the focused zone's title carries the band"
```

---

### Task 4: Docs and the full gate

**Files:**
- Modify: `docs/writing-a-backend.md` (contract listing + a bullet)
- Modify: `docs/composing.md` (the focus section)
- Modify: `docs/input.md` (one sentence in the focus part)
- Modify: `docs/internal/plans/separate-roots.md` (one pointer sentence)

- [ ] **Step 1: Write the contract entries** in `docs/writing-a-backend.md`, beside `attachRenderer` / `captureScopes`, in their comment style:

```ts
isFocused?(): boolean;                            // does the keyboard reach this tree?
onFocusChange?(handler: () => void): () => void;  // call the handler after it flips
```

Plus a bullet: one resolver with delivery, claimed overlays included; ordinary backends omit both and never see a call; single-root is unchanged.

- [ ] **Step 2: Write the public story** in `docs/composing.md`'s Focus section: a tree knows when the keyboard left it (`useFocus()` follows the surface; fields drop their caret), `useSurfaceFocus()` for chrome, the simulator's title band as the worked example. One short paragraph, no implementation detail.

- [ ] **Step 3: Cross-reference** — one sentence in `docs/input.md`'s focus material ("inside a composing surface, focus also needs the surface's — see composing.md"), and one sentence in `docs/internal/plans/separate-roots.md`'s Focus section pointing at `compose-surface-focus.md`.

- [ ] **Step 4: Full gate** (shared core/react paths are touched)

Run: `npm test` → expected: all files pass.
Run: `npm run typecheck` → expected: clean.

- [ ] **Step 5: Commit**

```bash
git add docs
git commit -m "docs(compose): a surface's keyboard focus is part of the contract"
```
