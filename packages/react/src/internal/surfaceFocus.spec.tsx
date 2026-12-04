// A surface that reports its keyboard focus: the tree inside must follow it —
// a field drops its caret when the composer sends keys elsewhere. The backend
// here stands in for a composing surface; the real one is `@flowtty/compose`.
import React from 'react';
import { expect, test } from 'vitest';
import type { Buffer } from '@flowtty/core';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import { Text, TextInput, render, useSurfaceFocus } from '@flowtty/react';

class FocusableTestBackend extends TestBackend {
  private focused = true;
  private readonly focusHandlers = new Set<() => void>();

  isFocused(): boolean {
    return this.focused;
  }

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

/** A backend with half the seam: treated as ordinary, so nothing changes. */
class HalfBackend extends TestBackend {
  isFocused(): boolean {
    return false;
  }
}

const inverseAt = (buffer: Buffer, x: number, y = 0): boolean => buffer.get(x, y).style.inverse === true;

test('a field loses its caret when its surface loses the keyboard', async () => {
  const backend = new FocusableTestBackend(10, 2);
  await render(<TextInput value="ab" />, backend);
  await flushAsync(backend);
  expect(inverseAt(backend.lastBuffer!, 2)).toBe(true); // the caret after 'ab'

  backend.setFocused(false);
  await flushAsync(backend);
  expect(backend.lastFrame).toContain('ab');
  expect(inverseAt(backend.lastBuffer!, 2)).toBe(false);

  backend.setFocused(true);
  await flushAsync(backend);
  expect(inverseAt(backend.lastBuffer!, 2)).toBe(true); // ...and comes back
});

function Probe(): React.ReactNode {
  return <Text>{useSurfaceFocus() ? 'keys' : 'quiet'}</Text>;
}

test('useSurfaceFocus gives app chrome the same answer', async () => {
  const backend = new FocusableTestBackend(10, 1);
  await render(<Probe />, backend);
  await flushAsync(backend);
  expect(backend.lastFrame).toContain('keys');

  backend.setFocused(false);
  await flushAsync(backend);
  expect(backend.lastFrame).toContain('quiet');

  backend.setFocused(true);
  await flushAsync(backend);
  expect(backend.lastFrame).toContain('keys');
});

test('an explicit isFocused override stays absolute on a blurred surface', async () => {
  const backend = new FocusableTestBackend(10, 2);
  backend.setFocused(false);
  await render(<TextInput value="ab" isFocused />, backend);
  await flushAsync(backend);
  expect(inverseAt(backend.lastBuffer!, 2)).toBe(true);
});

test('a backend with only isFocused is treated as ordinary', async () => {
  const backend = new HalfBackend(10, 2);
  await render(<TextInput value="ab" />, backend);
  await flushAsync(backend);
  expect(inverseAt(backend.lastBuffer!, 2)).toBe(true); // the provider is not installed
});
