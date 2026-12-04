# Compose surface focus: a tree knows when it lost the keyboard

Status: proposed (follow-up to `separate-roots.md`).

## Intent

`@flowtty/compose` routes keys to one surface, but a tree never learns it lost
them. `FocusGroup`/`useFocus` are tree-local, and outside a group `isFocused` is
always true for backward compatibility — so every surface's fields keep their
focused look (the caret, bold/cyan styling) no matter where the composer sends
keys. Observed first in the simulator: two fields look focused at once and one
of them is not; `TextInput` is honest — it renders the caret only when
`isFocused` is true; `isFocused` is what lies.

## Goals

- A component inside a composing surface counts as focused only while its own
  control is the focused one in its group **and** its surface holds the
  composer's keyboard focus.
- The focused surface is observable by the app, so chrome (a background band on
  the active zone) can follow it; the simulator shows this.
- Single-root apps are byte-for-byte unchanged and no backend gains a required
  member.

## Non-goals

- No change to `FocusGroup.isActive` semantics: a background group under a modal
  stays an app decision (the simulator's `Select` override stays).
- No composer chrome: the composer reports focus, it does not style anything.
- No change to pointer focus (`composer.focused` stays the input target).

## Approach (chosen: A)

- **The seam.** `Backend` gains two optional members in the `attachRenderer` /
  `captureScopes` family:
  - `isFocused?(): boolean` — whether keyboard focus reaches this backend's tree;
  - `onFocusChange?(handler: () => void): () => void` — called after the answer
    flips.
- **The surface.** `ComposerSurface` implements both. Focused means *the surface
  a key would be delivered to right now*: the active claim's input target while
  a claim is up, else the focused entry's. One resolver answers both routing
  and the focus signal, so the two cannot drift — and a claimed overlay with
  its own render root reports focused while it holds the keyboard, even though
  `composer.focused` has not moved.
- **One notifier.** `ComposerImpl` computes the keyboard target after every
  mutation that can change it (first surface, `focus()`, a claimed overlay
  opening, break-glass release, the tab ring, removal, dispose) and notifies
  the old and the new surface when it differs.
- **The adapter.** `render()` provides a `SurfaceFocusContext` (default `true`),
  keeping it in sync through `onFocusChange`. `useFocus` ANDs the context into
  `isFocused`; a public `useSurfaceFocus()` hook exposes it for app chrome.
  An explicit `isFocused` prop stays an absolute override (app decisions such as
  an inactive background group).
- **Single-root.** Backends omit both members; the context stays `true`; every
  `useFocus` answer is exactly today's.

Rejected: an app-level `Composer.onFocusChange` that every app threads into
every field (defaults stay wrong, and each app repeats the plumbing);
documentation only (the first thing a user hits stays broken).

## Rules (decided)

- Focus is per **surface**, not per entry: moving focus from a base region to a
  portaled overlay opened from it does not blur that tree.
- A claim moves the keyboard answer without moving `composer.focused`: the
  claim's surface is focused while the claim holds the keys, and the surface
  that owned them before hears a blur and then a focus again on release.
- Notifications fire after the change, old surface first; a change that leaves
  the keyboard target the same fires nothing.
- A surface with no subscribers, or a disposed one, is silent.
- `Composer.focused` keeps its meaning: the input target, `null` when none.

## The simulator

- The focused zone's title row gets a background band driven by
  `useSurfaceFocus()` (the whole zone would overpower every row; the title is
  enough). The field caret and bold/cyan styling follow the same signal
  automatically.
- The modal drops its hardcoded `isFocused`; the `Select` override for the
  claimed modal stays (background-group inertness is a different layer).

## Tests

- **compose**: `isFocused` flips on `focus()`, a claim opening and releasing,
  break-glass, the tab ring and removal; a claimed overlay with its own render
  root reports focused while `composer.focused` names another surface;
  `onFocusChange` fires for the old and the new surface once, and not at all
  for a no-op; a portaled overlay's focused surface is its opener.
- **react**: a `TextInput` over a blur-able backend loses the caret on blur and
  regains it on focus; a plain backend leaves every answer as it is today.
- **simulator**: after Tab crosses the split the caret and the title band move;
  a claimed modal keeps the opener's tree focused.

## Docs

- `writing-a-backend.md`: the two members in the contract listing, in the style
  of their neighbours.
- `composing.md`: the focus section gains the blur rule and `useSurfaceFocus()`;
  the simulator's zone band is the worked example.
- `input.md`: one sentence that inside a composing surface a component's focus
  also needs its surface's.
- `separate-roots.md`: a one-sentence pointer in its focus section.
- `CHANGELOG.md`: one `Unreleased` entry.
