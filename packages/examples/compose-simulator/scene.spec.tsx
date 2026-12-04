// The worked case, driven end to end through real surfaces, portals and keys:
// the same scene `main.tsx` plays on a terminal, mounted here over TestBackend.
import React from 'react';
import { expect, test } from 'vitest';
import type { Buffer } from '@flowtty/core';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';
import { createComposer, type Composer } from '@flowtty/compose';
import {
  CHAT_MESSAGES,
  createToastStore,
  mountSimulator,
  type SimulatorHost,
  type ToastStore,
} from './scene.js';

const WIDTH = 80;
const HEIGHT = 24;
const LEFT = { left: 0, top: 0, width: 40, height: HEIGHT };
const RIGHT = { left: 40, top: 0, width: 40, height: HEIGHT };

interface Harness {
  outer: TestBackend;
  composer: Composer;
  sim: SimulatorHost;
  toasts: ToastStore;
}

async function mount(): Promise<Harness> {
  const outer = new TestBackend(WIDTH, HEIGHT);
  const composer = createComposer(outer);
  // The scene's own default limit — the one value the app and the tests share.
  const toasts = createToastStore();
  const sim = await mountSimulator(composer, outer, toasts);
  await flushAsync(outer);
  return { outer, composer, sim, toasts };
}

// One screen rectangle as text, read from the composed buffer — what a viewer
// of that zone sees, independent of the other zone's cells.
function regionText(buffer: Buffer | null, rect: typeof LEFT): string {
  if (buffer === null) return '';
  const lines: string[] = [];
  for (let y = rect.top; y < rect.top + rect.height; y++) {
    let line = '';
    for (let x = rect.left; x < rect.left + rect.width; x++) line += buffer.get(x, y).char;
    lines.push(line.replace(/ +$/u, ''));
  }
  return lines.join('\n');
}

// Where a string sits in the composed frame, for the corner and style checks.
function findText(outer: TestBackend, text: string): { x: number; y: number } | null {
  const lines = outer.lastFrame.split('\n');
  for (let y = 0; y < lines.length; y++) {
    const x = lines[y]!.indexOf(text);
    if (x !== -1) return { x, y };
  }
  return null;
}

test('the worked case composes: two zones, a toast corner, a modal with scrim', async () => {
  const h = await mount();
  try {
    // The two zones compose before anything lands in the toast corner.
    const buffer = h.outer.lastBuffer!;
    const left = regionText(buffer, LEFT);
    const right = regionText(buffer, RIGHT);
    expect(left).toContain('BOARD');
    expect(left).toContain('task-00');
    expect(left).toContain('10 rows');
    expect(right).toContain('CHAT');
    expect(right).toContain('welcome to the chat');
    expect(right).toContain('Ctrl+C quits');

    // Toast pushes land in their own root, above the right zone's corner.
    h.toasts.push('toast: board synced');
    h.toasts.push('toast: chat online');
    await flushAsync(h.outer);

    // The toast corner is upper-right, not inside either zone's title row.
    const toast = findText(h.outer, 'toast: board synced');
    expect(toast).not.toBeNull();
    expect(toast!.y).toBeLessThan(HEIGHT / 2);
    expect(toast!.x).toBeGreaterThanOrEqual(WIDTH / 2);
    expect(h.outer.lastFrame).toContain('toast: chat online');

    // Tab crosses the split: one focusable per tree, so each group leaves it
    // to the composer's ring.
    expect(h.composer.focused).toBe(h.sim.left);
    h.outer.press({ name: 'tab' });
    await flushAsync(h.outer);
    expect(h.composer.focused).toBe(h.sim.right);
    h.outer.press({ name: 'tab', shift: true });
    await flushAsync(h.outer);
    expect(h.composer.focused).toBe(h.sim.left);

    const before = h.outer.lastBuffer!;
    expect(before.get(0, 0).char).toBe('B');
    expect(before.get(0, 0).style.bold).toBe(true);
    expect(before.get(RIGHT.left, 0).char).toBe('C');
    expect(before.get(RIGHT.left, 0).style.bold).toBe(true);

    // The modal opens from the LEFT tree and sits centered over a scrim.
    h.outer.press({ name: 'o' });
    await flushAsync(h.outer);
    expect(h.composer.focused).toBe(h.sim.left);

    const lines = h.outer.lastFrame.split('\n');
    // The modal's border title ' compose ' — bare 'compose' also matches the
    // chat's "the composer keeps roots apart" row.
    const modalRow = lines.findIndex((line) => line.includes(' compose '));
    expect(modalRow).toBeGreaterThanOrEqual(6);
    expect(modalRow).toBeLessThanOrEqual(10);
    const modalCol = lines[modalRow]!.indexOf(' compose ');
    expect(modalCol).toBeGreaterThanOrEqual(14);
    expect(modalCol).toBeLessThanOrEqual(26);

    const after = h.outer.lastBuffer!;
    expect(after.get(0, 0).style.dim).toBe(true);
    expect(after.get(0, 0).style.bold).toBeUndefined();
    expect(after.get(RIGHT.left, 0).style.dim).toBe(true);
  } finally {
    h.sim.dispose();
  }
});

test("the modal's backdrop click closes it and un-inerts the zones", async () => {
  const h = await mount();
  try {
    h.outer.press({ name: 'o' });
    await flushAsync(h.outer);
    expect(h.outer.lastFrame).toContain(' compose ');
    expect(h.composer.focused).toBe(h.sim.left);

    // A claim confines Tab to the claim's entry while it is up.
    h.outer.press({ name: 'tab' });
    await flush();
    expect(h.composer.focused).toBe(h.sim.left);

    // The modal's field takes a key; the right zone stays deaf.
    h.outer.press({ name: 'x' });
    await flush();
    expect(h.outer.lastFrame).toContain('x');
    expect(regionText(h.outer.lastBuffer, RIGHT)).toContain('draft: (empty)');

    // A press outside the modal region is the claim's backdrop event.
    h.outer.mouse('down', 2, 2);
    h.outer.mouse('up', 2, 2);
    await flushAsync(h.outer);
    expect(h.outer.lastFrame).not.toContain(' compose ');
    expect(h.composer.focused).toBe(h.sim.left);

    // With the claim gone, the split is live again: Tab crosses, typing lands.
    h.outer.press({ name: 'tab' });
    await flushAsync(h.outer);
    expect(h.composer.focused).toBe(h.sim.right);
    h.outer.press({ name: 'h' });
    h.outer.press({ name: 'i' });
    await flush();
    expect(regionText(h.outer.lastBuffer, RIGHT)).toContain('draft: "hi"');
  } finally {
    h.sim.dispose();
  }
});

test("the modal was opened from the left tree — its submit reads the left root's state", async () => {
  const h = await mount();
  try {
    // Move the board's cursor inside the LEFT root; this is its state.
    h.outer.press({ name: 'j' });
    h.outer.press({ name: 'j' });
    await flush();
    expect(regionText(h.outer.lastBuffer, LEFT)).toContain('BOARD · task-02');

    // The portaled modal reads that same state: it belongs to this tree.
    h.outer.press({ name: 'o' });
    await flushAsync(h.outer);
    expect(h.outer.lastFrame).toContain('re: task-02');

    h.outer.type('ping');
    await flush();
    h.outer.press({ name: 'return' });
    await flushAsync(h.outer);

    // The submit wrote back into the left root's state, and closed the modal.
    expect(regionText(h.outer.lastBuffer, LEFT)).toContain('last: sent "ping" re: task-02');
    expect(h.outer.lastFrame).not.toContain(' compose ');
  } finally {
    h.sim.dispose();
  }
});

test('wheel over the left list scrolls it and leaves the right zone still', async () => {
  const h = await mount();
  try {
    const beforeLeft = regionText(h.outer.lastBuffer, LEFT);
    const beforeRight = regionText(h.outer.lastBuffer, RIGHT);
    // Row 0 is the zone title; the list's first visible row is row 1.
    expect(beforeLeft.split('\n')[1]).toContain('task-00');
    // The right chat overflows at this size and rests at its first row: a
    // wheel that leaked across the split would move it, so the still
    // assertions below have teeth.
    expect(beforeRight.split('\n')[1]).toContain('1. welcome to the chat');
    expect(beforeRight).not.toContain(`${CHAT_MESSAGES.length}.`);

    // Two notches at three rows each: the list's first visible row moves.
    h.outer.wheel('down', 5, 5, 2);
    await flush();

    const afterLeft = regionText(h.outer.lastBuffer, LEFT);
    const afterRight = regionText(h.outer.lastBuffer, RIGHT);
    const afterRows = afterLeft.split('\n');
    expect(afterRows[1]).toContain('task-06');
    expect(afterRows[1]).not.toContain('task-00');
    expect(afterRows.slice(1, 22).join('\n')).not.toContain('task-00');
    // Isolation: the neighbouring root's pixels did not move at all — the
    // chat still rests at its first row, and nothing else in the zone changed.
    expect(afterRight.split('\n')[1]).toContain('1. welcome to the chat');
    expect(afterRight).toBe(beforeRight);
  } finally {
    h.sim.dispose();
  }
});

test("the break-glass chord releases the modal's claim without exiting", async () => {
  const h = await mount();
  try {
    h.outer.press({ name: 'o' });
    await flushAsync(h.outer);
    expect(h.outer.lastFrame).toContain(' compose ');

    // The modal consumes the control chord, as a trapping surface does.
    expect(h.outer.press({ name: 'c', ctrl: true })).toBe(true);
    expect(h.outer.press({ name: 'c', ctrl: true })).toBe(true);
    await flushAsync(h.outer);

    // The claim is gone: focus reveals the topmost entry below it and the
    // modal stays painted (the chord releases, it does not dismiss).
    expect(h.composer.focused).toBe(h.sim.toast);
    expect(h.outer.lastFrame).toContain(' compose ');

    // Nothing claims Ctrl+C any more, so the backend's default would fire.
    expect(h.outer.press({ name: 'c', ctrl: true })).toBe(false);

    // The zones hear keys again; the right field takes them.
    h.composer.focus(h.sim.right);
    await flushAsync(h.outer);
    h.outer.type('ok');
    await flush();
    expect(regionText(h.outer.lastBuffer, RIGHT)).toContain('draft: "ok"');
  } finally {
    h.sim.dispose();
  }
});

test('a terminal resize reflows the scene: the split follows and the toast corner stays anchored', async () => {
  const h = await mount();
  try {
    // The terminal grew. The zones tile the new screen: half + remainder.
    h.outer.resize(100, 30);
    await flushAsync(h.outer);
    expect(h.sim.left.size()).toEqual({ width: 50, height: 30 });
    expect(h.sim.right.size()).toEqual({ width: 50, height: 30 });
    expect(regionText(h.outer.lastBuffer, { left: 0, top: 0, width: 50, height: 30 })).toContain('BOARD');
    expect(regionText(h.outer.lastBuffer, { left: 50, top: 0, width: 50, height: 30 })).toContain('CHAT');

    // The toast corner stays anchored to the NEW right edge (width - 28 - 2):
    // at the mount size it sat at x = 50, and must have moved with the screen.
    h.toasts.push('toast: resized');
    await flushAsync(h.outer);
    const toast = findText(h.outer, 'toast: resized');
    expect(toast).not.toBeNull();
    expect(toast!.x).toBeGreaterThanOrEqual(65);
  } finally {
    h.sim.dispose();
  }
});

test('the modal centers on the screen as it is when it opens, not as it was at mount', async () => {
  const h = await mount();
  try {
    h.outer.resize(100, 30);
    await flushAsync(h.outer);
    h.outer.press({ name: 'o' });
    await flushAsync(h.outer);

    // modalRect on 100x30 is 48x7 at (26, 11) — the border title ' compose '
    // lands on its top-left. Centered on the mount screen it sat at (17, 8).
    const lines = h.outer.lastFrame.split('\n');
    const modalRow = lines.findIndex((line) => line.includes(' compose '));
    expect(modalRow).toBeGreaterThanOrEqual(10);
    expect(modalRow).toBeLessThanOrEqual(12);
    const modalCol = lines[modalRow]!.indexOf(' compose ');
    expect(modalCol).toBeGreaterThanOrEqual(26);
    expect(modalCol).toBeLessThanOrEqual(30);

    // ...and the scrim covers the new screen's corner.
    expect(h.outer.lastBuffer!.get(0, 0).style.dim).toBe(true);
  } finally {
    h.sim.dispose();
  }
});

// Any inverse cell in a region: the field's caret is the only one the zones
// draw (the board's selected row is in the other region).
function regionHasInverse(buffer: Buffer, rect: typeof LEFT): boolean {
  for (let y = rect.top; y < rect.top + rect.height; y++) {
    for (let x = rect.left; x < rect.left + rect.width; x++) {
      if (buffer.get(x, y).style.inverse === true) return true;
    }
  }
  return false;
}

test('the keyboard focus moves the title band and the caret with Tab', async () => {
  const h = await mount();
  try {
    // The left region holds the keyboard at mount: its title carries the band,
    // the right field draws no caret yet.
    expect(h.outer.lastBuffer!.get(0, 0).style.bg).toBe('blue');
    expect(h.outer.lastBuffer!.get(RIGHT.left, 0).style.bg).toBeUndefined();
    expect(regionHasInverse(h.outer.lastBuffer!, RIGHT)).toBe(false);

    h.outer.press({ name: 'tab' });
    await flushAsync(h.outer);

    expect(h.outer.lastBuffer!.get(0, 0).style.bg).toBeUndefined();
    expect(h.outer.lastBuffer!.get(RIGHT.left, 0).style.bg).toBe('blue');
    expect(regionHasInverse(h.outer.lastBuffer!, RIGHT)).toBe(true);
  } finally {
    h.sim.dispose();
  }
});

test("the Select at the left zone's bottom edge opens its popup above the trigger", async () => {
  const h = await mount();
  try {
    // The pagination Select is the left zone's LAST row: its popup has no room
    // below and flips above the trigger — fully on the composed screen, not
    // clipped by the region's bottom edge.
    h.outer.mouse('down', 2, HEIGHT - 1);
    h.outer.mouse('up', 2, HEIGHT - 1);
    await flushAsync(h.outer);

    for (const label of ['20 rows', '50 rows']) {
      const at = findText(h.outer, label);
      expect(at, label).not.toBeNull();
      expect(at!.y).toBeLessThan(HEIGHT - 1);
    }
    // The trigger stays the last row, still showing the current value.
    expect(h.outer.lastFrame.split('\n')[HEIGHT - 1]).toContain('10 rows');

    // Escape closes the popup; the pagin size is unchanged (nothing picked).
    h.outer.press({ name: 'escape' });
    await flushAsync(h.outer);
    expect(findText(h.outer, '20 rows')).toBeNull();
    expect(h.outer.lastFrame.split('\n')[HEIGHT - 1]).toContain('10 rows');
  } finally {
    h.sim.dispose();
  }
});
