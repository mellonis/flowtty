// The render handle's `flushSync` — the synchronous half of a key's contract, from
// outside the tree. What a `useInput` handler gets for free ("state updates land
// before the dispatch returns, and only the repaint defers to a microtask") a
// host layer outside React needs too: keys it claims run ahead of the tree's
// delivery, and their state must be as fresh as any handler's by the time the
// repaint sees it. Without the hatch those updates land on the Scheduler's
// macrotask and `flush()`-style waits read a stale frame (the trap documented on
// `flushAsync` in @flowtty/core/testing).
import React, { useState } from 'react';
import { test, expect } from 'vitest';
import { render } from './render.js';
import { Text } from '../components/base/Text.js';
import { TestBackend, flush, flushAsync } from '@flowtty/core/testing';

test("a state update under the handle's flushSync lands before it returns — a microtask pair sees the frame", async () => {
  let setText: (s: string) => void = () => {};
  function App(): React.ReactNode {
    const [s, set] = useState('before');
    setText = set;
    return <Text>{s}</Text>;
  }
  const backend = new TestBackend(20, 1);
  const app = await render(<App />, backend);
  await flushAsync(backend);
  // No macrotask between the update and the assertion — the gap `flush()` covers.
  app.flushSync(() => setText('after'));
  await flush();
  expect(backend.lastFrame).toContain('after');
  app.unmount();
});

test('the hatch returns what its callback returned', async () => {
  const backend = new TestBackend(20, 1);
  const app = await render(<Text>hi</Text>, backend);
  expect(app.flushSync(() => 7)).toBe(7);
  app.unmount();
});
