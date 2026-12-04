import { createElement, useState } from 'react';
import { describe, expect, test } from 'vitest';
import { Box, FocusGroup, Text, TextInput, render, useInput } from '@flowtty/react';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';
import { createComposer } from './index.js';

// A controlled field that records every value it is edited to. The ledger is
// how these tests tell WHICH tree (and which field) a keystroke reached —
// there is no second focus source to read instead.
function LoggedField({ log, index }: { log: string[]; index: number }) {
  const [value, setValue] = useState('');
  return createElement(TextInput, {
    value,
    width: 8,
    onChange: (next: string) => {
      log[index] = next;
      setValue(next);
    },
  });
}

// A region's tree: two fields in one FocusGroup, stacked so a frame shows both.
// `loopFocus: false` is the tree's edge saying "Tab at my bounds is not mine" —
// the composer's ring picks it up from there.
function Fields({ log, loopFocus = true }: { log: string[]; loopFocus?: boolean }) {
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(
      FocusGroup,
      { loopFocus },
      createElement(LoggedField, { log, index: 0 }),
      createElement(LoggedField, { log, index: 1 }),
    ),
  );
}

// One field: a FocusGroup with a single id bails on Tab (`ids.length < 2`), so
// every Tab in that tree reaches the composer unconsumed — the cleanest probe
// of the ring itself.
function OneField({ log }: { log: string[] }) {
  return createElement(
    Box,
    { flexDirection: 'column' },
    createElement(FocusGroup, { loopFocus: false }, createElement(LoggedField, { log, index: 0 })),
  );
}

const rect = (left: number, width: number) =>
  ({ kind: 'rect' as const, rect: { left, top: 0, width, height: 4 } });
const full = { kind: 'rect' as const, rect: { left: 0, top: 0, width: 40, height: 4 } };
const fit = { kind: 'fit' as const };

describe('focus ring', () => {
  test("Tab at one region's edge moves focus to the next region", async () => {
    const outer = new TestBackend(40, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: rect(0, 20) });
    const right = composer.surface({ size: rect(20, 20) });
    const leftLog: string[] = [];
    const rightLog: string[] = [];

    const leftRoot = await render(createElement(Fields, { log: leftLog, loopFocus: false }), left);
    const rightRoot = await render(createElement(Fields, { log: rightLog, loopFocus: false }), right);

    try {
      await flushAsync(outer);
      expect(composer.focused).toBe(left);

      // Inside the region's own tree Tab is still the group's: focus moves to
      // the second field and the key is consumed there.
      expect(outer.press({ name: 'tab' })).toBe(true);
      await flush();
      expect(outer.press({ name: 'a' })).toBe(true);
      await flush();
      expect(leftLog[1]).toBe('a');

      // At the last field the group leaves Tab unconsumed; the ring rotates
      // `focused` to the next entry, and typing lands in the neighbour's field.
      expect(outer.press({ name: 'tab' })).toBe(true);
      await flushAsync(outer);
      expect(composer.focused).toBe(right);

      expect(outer.press({ name: 'x' })).toBe(true);
      await flush();
      expect(rightLog[0]).toBe('x');
      expect(rightLog[1]).toBeUndefined();

      // Shift-Tab at the neighbour's first field walks the ring backwards.
      // The left tree's group remembers where the ring left it (its last field).
      expect(outer.press({ name: 'tab', shift: true })).toBe(true);
      await flushAsync(outer);
      expect(composer.focused).toBe(left);
      expect(outer.press({ name: 'b' })).toBe(true);
      await flush();

      // The left field keeps what was typed before the ring left it, plus this.
      expect(leftLog[1]).toBe('ab');
      expect(leftLog[0]).toBeUndefined();
      expect(rightLog[0]).toBe('x');
    } finally {
      rightRoot.unmount();
      leftRoot.unmount();
      composer.dispose();
    }
  });

  test('a claim confines Tab to its entry', async () => {
    const outer = new TestBackend(40, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: rect(0, 20) });
    const right = composer.surface({ size: rect(20, 20) });
    const leftLog: string[] = [];
    const rightLog: string[] = [];
    const modalLog: string[] = [];

    const leftRoot = await render(createElement(Fields, { log: leftLog, loopFocus: false }), left);
    const rightRoot = await render(createElement(Fields, { log: rightLog, loopFocus: false }), right);
    const modal = composer.overlay({ opener: left, claim: true, size: full });
    const modalRoot = await render(createElement(Fields, { log: modalLog, loopFocus: false }), modal);

    try {
      await flushAsync(outer);
      composer.focus(modal);
      expect(composer.focused).toBe(modal);

      // Tab moves inside the claiming tree ...
      expect(outer.press({ name: 'tab' })).toBe(true);
      await flush();
      // ... and at that tree's edge the composer must not walk out of the
      // claim: everything below is inert, so there is no next entry to visit.
      outer.press({ name: 'tab' });
      await flush();
      expect(composer.focused).toBe(modal);

      expect(outer.press({ name: 'z' })).toBe(true);
      await flush();
      expect(modalLog[1]).toBe('z');
      expect(modalLog[0]).toBeUndefined();
      // The inert regions never heard the escape attempt or the typing.
      expect(leftLog).toEqual([]);
      expect(rightLog).toEqual([]);
    } finally {
      modalRoot.unmount();
      rightRoot.unmount();
      leftRoot.unmount();
      composer.dispose();
    }
  });

  test('an inert region is skipped by the ring', async () => {
    const outer = new TestBackend(30, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: rect(0, 10) });
    const mid = composer.surface({ size: rect(10, 10) });
    const right = composer.surface({ size: rect(20, 10) });
    const leftLog: string[] = [];
    const midLog: string[] = [];
    const rightLog: string[] = [];
    const modalLog: string[] = [];

    const leftRoot = await render(createElement(OneField, { log: leftLog }), left);
    const midRoot = await render(createElement(OneField, { log: midLog }), mid);
    const rightRoot = await render(createElement(OneField, { log: rightLog }), right);

    let modalRoot: { unmount(): void } | undefined;

    try {
      await flushAsync(outer);
      // Unclaimed, the ring visits every entry in order.
      expect(composer.focused).toBe(left);
      outer.press({ name: 'tab' });
      await flush();
      expect(composer.focused).toBe(mid);
      outer.press({ name: 'tab' });
      await flushAsync(outer);
      expect(composer.focused).toBe(right);
      outer.press({ name: 'm' });
      await flush();
      expect(rightLog[0]).toBe('m');

      // A claim opened from the middle region makes every region below it
      // inert. Tab no longer visits them — the ring's only candidate is the
      // claim's entry.
      const modal = composer.overlay({ opener: mid, claim: true, size: full });
      modalRoot = await render(createElement(OneField, { log: modalLog }), modal);
      await flushAsync(outer);
      composer.focus(modal);
      await flushAsync(outer);
      expect(composer.focused).toBe(modal);

      outer.press({ name: 'tab' });
      await flush();
      expect(composer.focused).toBe(modal);
      outer.press({ name: 'tab' });
      await flush();
      expect(composer.focused).toBe(modal);
      outer.press({ name: 'k' });
      await flush();
      expect(modalLog[0]).toBe('k');
      // None of the inert regions heard the escape attempts or the typing.
      expect(leftLog).toEqual([]);
      expect(midLog).toEqual([]);
      expect(rightLog[0]).toBe('m');

      // Closing the claim restores focus to its opener and the ring resumes
      // at that entry: the region the claim covered, then its neighbour.
      modal.close();
      await flushAsync(outer);
      expect(composer.focused).toBe(mid);
      outer.press({ name: 'tab' });
      await flushAsync(outer);
      expect(composer.focused).toBe(right);
      outer.press({ name: 'r' });
      await flush();
      expect(rightLog[0]).toBe('mr');
    } finally {
      modalRoot?.unmount();
      rightRoot.unmount();
      midRoot.unmount();
      leftRoot.unmount();
      composer.dispose();
    }
  });

  // The ring is one stop per TREE, not per entry. An unclaimed overlay portaled
  // from an earlier region owns no renderer, so its input target is that
  // region's tree: entries [B1, B2, B3, O(≡B2)] must ring B1→B2→B3→B1, not
  // B1→B2→B3→O→B1 (which would revisit B2 and make b2 a phantom stop).
  test('a portaled entry sharing a tree with an earlier region is skipped on the way around', async () => {
    const outer = new TestBackend(30, 4);
    const composer = createComposer(outer);
    const first = composer.surface({ size: rect(0, 10) });
    const second = composer.surface({ size: rect(10, 10) });
    const third = composer.surface({ size: rect(20, 10) });
    const firstLog: string[] = [];
    const secondLog: string[] = [];
    const thirdLog: string[] = [];

    const firstRoot = await render(createElement(OneField, { log: firstLog }), first);
    const secondRoot = await render(createElement(OneField, { log: secondLog }), second);
    const thirdRoot = await render(createElement(OneField, { log: thirdLog }), third);

    try {
      await flushAsync(outer);
      // Opened from the middle region and never mounted: a portaled overlay
      // whose content belongs to the middle tree. It lands last in the entries.
      composer.overlay({ opener: second, size: fit });

      expect(composer.focused).toBe(first);
      outer.press({ name: 'tab' });
      await flush();
      expect(composer.focused).toBe(second);
      outer.press({ name: 'tab' });
      await flush();
      expect(composer.focused).toBe(third);

      // The next TREE after the third is the first: the overlay is the middle
      // tree again, not a new stop.
      outer.press({ name: 'tab' });
      await flush();
      expect(composer.focused).toBe(first);

      // And the walk keeps going through the real order, not through the
      // phantom stop: first → second, never "first → overlay".
      outer.press({ name: 'tab' });
      await flush();
      expect(composer.focused).toBe(second);
    } finally {
      thirdRoot.unmount();
      secondRoot.unmount();
      firstRoot.unmount();
      composer.dispose();
    }
  });

  // Disposing a base region is public API. An overlay that tree opened can be
  // left behind as an entry with no live owner; focus must never resolve to the
  // disposed surface (and the ring must never stop on that orphan).
  test('disposing a base region with a portaled overlay open never leaves focus on the disposed surface', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: rect(0, 20) });
    const baseLog: string[] = [];
    const liveLog: string[] = [];

    const baseRoot = await render(createElement(OneField, { log: baseLog }), base);
    // A live overlay with its own tree, then an older-slot orphan-to-be: the
    // LIFO sibling rule puts the portaled one directly above the base.
    const live = composer.overlay({ opener: base, size: fit });
    const liveRoot = await render(createElement(OneField, { log: liveLog }), live);
    const portaled = composer.overlay({ opener: base, size: fit });

    try {
      await flushAsync(outer);
      composer.focus(portaled);
      // Focus is in the base's tree (the portaled entry owns no renderer).
      expect(composer.focused).toBe(base);

      base.dispose?.();
      await flushAsync(outer);

      // The orphaned portaled entry is the slot the old fallback picked; it
      // must be skipped for the live overlay instead.
      expect(composer.focused).not.toBe(base);
      expect(composer.focused).toBe(live);
      expect(() => outer.press({ name: 'tab' })).not.toThrow();
      await flush();
      expect(composer.focused).toBe(live);

      // With the last live entry gone only the orphan remains: nothing to focus.
      live.dispose?.();
      await flushAsync(outer);
      expect(composer.focused).toBeNull();
      expect(() => outer.press({ name: 'tab' })).not.toThrow();
    } finally {
      liveRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  test('focus returns to the opener when the overlay closes', async () => {
    const outer = new TestBackend(40, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: rect(0, 20) });
    const right = composer.surface({ size: rect(20, 20) });
    const leftLog: string[] = [];
    const rightLog: string[] = [];
    const modalLog: string[] = [];

    const leftRoot = await render(createElement(Fields, { log: leftLog, loopFocus: false }), left);
    const rightRoot = await render(createElement(Fields, { log: rightLog, loopFocus: false }), right);
    // Opened from the RIGHT region while focus was in the LEFT one: returning
    // to the opener must be observable, not "wherever focus happened to be".
    const modal = composer.overlay({ opener: right, claim: true, size: full });
    const modalRoot = await render(createElement(Fields, { log: modalLog, loopFocus: false }), modal);

    try {
      await flushAsync(outer);
      expect(composer.focused).toBe(left);
      composer.focus(modal);
      await flushAsync(outer);
      expect(composer.focused).toBe(modal);

      outer.press({ name: 'tab' });
      await flush();
      outer.press({ name: 'w' });
      await flush();
      expect(modalLog[1]).toBe('w');

      modal.close();
      await flushAsync(outer);

      // The opener — the right region — owns focus again, not the left region
      // that held it before the overlay opened.
      expect(composer.focused).toBe(right);
      outer.press({ name: 'q' });
      await flush();
      expect(rightLog[0]).toBe('q');
      expect(leftLog[0]).toBeUndefined();
      expect(leftLog[1]).toBeUndefined();
    } finally {
      modalRoot.unmount();
      rightRoot.unmount();
      leftRoot.unmount();
      composer.dispose();
    }
  });

  // The getter is total for the ring: an empty stack has nothing to focus, so
  // it says so rather than throwing. Loading a surface gives focus an owner;
  // dispose removes every candidate again.
  test('focused is null when there is no surface to focus', () => {
    const outer = new TestBackend(10, 2);
    const composer = createComposer(outer);
    expect(composer.focused).toBeNull();

    const surface = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 10, height: 2 } } });
    expect(composer.focused).toBe(surface);

    composer.dispose();
    expect(composer.focused).toBeNull();
  });

  // The ownership rule from Task 6, now applied to focus: an overlay whose
  // content is portaled from its opener owns no renderer, so focus names the
  // surface whose tree actually hears the keys — not the entry.
  // Parked finding: the claim branch made the claimed entry the focus target
  // without checking that its content still had a live tree. A claimed
  // portaled overlay resolves to its opener's surface, so disposing the opener
  // must not let Tab resurrect it.
  test('a claimed portaled overlay whose opener is disposed never resurrects the disposed surface on Tab', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: rect(0, 10) });
    const live = composer.surface({ size: rect(10, 10) });
    const baseLog: string[] = [];
    const liveLog: string[] = [];

    const baseRoot = await render(createElement(OneField, { log: baseLog }), base);
    const liveRoot = await render(createElement(OneField, { log: liveLog }), live);
    // Opened from the base, claimed, and portaled: no root of its own, so its
    // content and input belong to the base tree.
    const modal = composer.overlay({ opener: base, claim: true, size: fit });

    try {
      await flushAsync(outer);
      composer.focus(modal);
      expect(composer.focused).toBe(base);

      base.dispose?.();
      await flushAsync(outer);
      // The focus fallback lands on the live region, not the orphan.
      expect(composer.focused).toBe(live);

      // Tab inside the now-orphaned claim must not make the disposed base the
      // focused surface again.
      expect(() => outer.press({ name: 'tab' })).not.toThrow();
      await flush();
      expect(composer.focused).not.toBe(base);
      expect(composer.focused).toBe(live);
    } finally {
      liveRoot.unmount();
      baseRoot.unmount();
      composer.dispose();
    }
  });

  // Parked finding: a removal can leave focus with no live owner at all (the
  // entry and its portaled siblings all resolved to the removed tree), and Tab
  // must still re-enter the ring instead of being stuck forever.
  test('Tab re-enters the ring when a removal leaves focus with no live owner', async () => {
    const outer = new TestBackend(30, 4);
    const composer = createComposer(outer);
    const first = composer.surface({ size: rect(0, 10) });
    const second = composer.surface({ size: rect(10, 10) });
    const firstLog: string[] = [];
    const secondLog: string[] = [];

    const firstRoot = await render(createElement(OneField, { log: firstLog }), first);
    const secondRoot = await render(createElement(OneField, { log: secondLog }), second);
    // Entries [first, second, overlay(≡second)]: the overlay owns no renderer,
    // so its input target is the second tree.
    const portaled = composer.overlay({ opener: second, size: fit });

    try {
      await flushAsync(outer);
      composer.focus(portaled);
      expect(composer.focused).toBe(second);

      // The focused entry and the overlay both name the second tree; disposing
      // it removes every live target the slot had, so focus falls to null.
      second.dispose?.();
      await flushAsync(outer);
      expect(composer.focused).toBeNull();

      // Tab is the ring's: it enters at the remaining live region.
      expect(outer.press({ name: 'tab' })).toBe(true);
      await flushAsync(outer);
      expect(composer.focused).toBe(first);
      outer.press({ name: 'a' });
      await flush();
      expect(firstLog[0]).toBe('a');
      expect(secondLog).toEqual([]);
    } finally {
      secondRoot.unmount();
      firstRoot.unmount();
      composer.dispose();
    }
  });

  test('focus follows the input target, not the entry', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const base = composer.surface({ size: full });
    const log: string[] = [];

    const root = await render(createElement(OneField, { log }), base);
    try {
      await flushAsync(outer);
      // No root ever mounts on this surface: its pixels (if any) and its keys
      // belong to the opener's tree.
      const modal = composer.overlay({ opener: base, claim: true, size: fit });
      composer.focus(modal);
      expect(composer.focused).toBe(base);

      outer.press({ name: '5' });
      await flush();
      expect(log[0]).toBe('5');
    } finally {
      root.unmount();
      composer.dispose();
    }
  });
});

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
    const outer = new TestBackend(40, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: rect(0, 20) });
    composer.surface({ size: rect(20, 20) });
    const heard: string[] = [];
    left.onFocusChange(() => heard.push('left'));
    // No render root attaches to the overlay: its content is the opener's tree,
    // so the keyboard answer must not move.
    const overlay = composer.overlay({ opener: left, size: rect(0, 20) });
    composer.focus(overlay);
    expect(composer.focused).toBe(left);
    expect(left.isFocused()).toBe(true);
    expect(heard).toEqual([]);
  });

  test('a claimed overlay with its own render root owns the keyboard', async () => {
    const outer = new TestBackend(40, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: rect(0, 20) });
    const right = composer.surface({ size: rect(20, 20) });
    function Trap() {
      useInput((key) => key.ctrl === true && key.name === 'c');
      return createElement(Text, null, 'trap');
    }
    const overlay = composer.overlay({ opener: left, claim: true, size: rect(0, 20) });
    await render(createElement(Trap), overlay); // attachRenderer makes the surface the input target
    expect(overlay.isFocused()).toBe(true); // the claim holds the keys...
    expect(composer.focused).toBe(left); // ...though the focused entry did not move
    outer.press({ name: 'c', ctrl: true });
    outer.press({ name: 'c', ctrl: true }); // break-glass releases
    expect(overlay.isFocused()).toBe(false);
    expect(right.isFocused()).toBe(true); // the entry below took the keyboard
  });

  test('the tab ring flips the surfaces', async () => {
    const outer = new TestBackend(40, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: rect(0, 20) });
    const right = composer.surface({ size: rect(20, 20) });
    const log: string[] = [];
    await render(createElement(OneField, { log }), left);
    await render(createElement(OneField, { log }), right);
    outer.press({ name: 'tab' });
    await flush();
    expect(right.isFocused()).toBe(true);
    expect(left.isFocused()).toBe(false);
  });

  test('a disposed surface goes quiet; its neighbour takes the keyboard', () => {
    const outer = new TestBackend(40, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: rect(0, 20) });
    const right = composer.surface({ size: rect(20, 20) });
    const heard: string[] = [];
    left.onFocusChange(() => heard.push('left'));
    right.onFocusChange(() => heard.push('right'));
    composer.focus(right);
    right.dispose?.();
    expect(right.isFocused()).toBe(false);
    expect(left.isFocused()).toBe(true);
    expect(heard).toEqual(['left', 'right', 'left']); // the dead one never heard its own blur
  });
});

test('a claimed overlay with its own root blurs the opener when that root attaches', async () => {
  const outer = new TestBackend(40, 4);
  const composer = createComposer(outer);
  const left = composer.surface({ size: rect(0, 20) });
  const right = composer.surface({ size: rect(20, 20) });
  function Trap() {
    useInput((key) => key.ctrl === true && key.name === 'c');
    return createElement(Text, null, 'trap');
  }
  const overlay = composer.overlay({ opener: left, claim: true, size: rect(0, 20) });
  const heard: string[] = [];
  left.onFocusChange(() => heard.push('left'));
  right.onFocusChange(() => heard.push('right'));
  overlay.onFocusChange(() => heard.push('overlay'));

  // Portaled (no renderer yet): the opener's tree owns the content and the keys.
  expect(overlay.isFocused()).toBe(false);
  expect(left.isFocused()).toBe(true);

  // The attach flips the keyboard answer (see Entry.inputTarget): the opener
  // must hear its blur, and so must the overlay its focus.
  const root = await render(createElement(Trap), overlay);
  expect(overlay.isFocused()).toBe(true);
  expect(left.isFocused()).toBe(false);
  expect(heard).toEqual(['left', 'overlay']);

  // Release: the overlay hears its blur, the entry below gains the keyboard.
  outer.press({ name: 'c', ctrl: true });
  outer.press({ name: 'c', ctrl: true });
  expect(heard).toEqual(['left', 'overlay', 'overlay', 'right']);
  root.unmount();
  composer.dispose();
});

test('a throwing focus handler cannot stop the other surface hearing', () => {
  const outer = new TestBackend(40, 4);
  const errors: string[] = [];
  const composer = createComposer(outer, { onError: (info) => errors.push(info.source) });
  const left = composer.surface({ size: rect(0, 20) });
  const right = composer.surface({ size: rect(20, 20) });
  const heard: string[] = [];
  left.onFocusChange(() => { throw new Error('boom'); });
  right.onFocusChange(() => heard.push('right'));
  expect(() => composer.focus(right)).not.toThrow();
  expect(heard).toEqual(['right']); // the winner still heard
  expect(errors).toEqual(['callback']);
  composer.dispose();
});
