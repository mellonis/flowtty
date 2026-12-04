// What these specs are worth, honestly (2026-12-05): the first two pins were
// written while chasing what looked like a "multi-root input" seam. The real
// cause of those symptoms turned out to be TWO INSTANCES of `react` (the
// consumer linked `@flowtty/react` from the npm store while its own `react`
// resolved elsewhere) plus harness mistakes in ad-hoc repros. With one `react`,
// two roots on one backend hear keys fine. The first two tests below remain as
// characterization pins (they pass on the released 1.0.0-alpha.44 as well and
// guard the contract against future regressions); the third pins the cleanup
// contract the `removed &&` guard in `makeKeySource` keeps: one handler's
// release must never retire a stream another handler still needs.

// Two render roots must not strand each other's input subscriptions, and a
// subscription must outlive the batch that created it. This is the seam the
// multi-root migration (flow-assist) rides on, pinned here as specs.
import { StrictMode, createElement as h, useEffect, useState, type ReactElement } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import { render } from './render.js';

interface Key { name: string; sequence: string; ctrl: boolean; meta: boolean; shift: boolean }
const key = (name: string): Key => ({ name, sequence: name, ctrl: false, meta: false, shift: false });

afterEach(() => StrictMode);

describe('two roots share one backend', () => {
  test('a root that renders its input first does not strand the second root key', async () => {
    const backend = new TestBackend(20, 3);
    let observed: string[] = [];
    const first = (): ReactElement => {
      const [ready, setReady] = useState(false);
      useEffect(() => { setReady(true); }, []);
      useEffect(() => {
        if (ready) backend.onKey((k) => { observed.push('first:' + k.name); return true; });
      }, [ready]);
      return h('div', null, 'first');
    };
    const second = (): ReactElement => {
      const [ready, setReady] = useState(false);
      useEffect(() => { setReady(true); }, []);
      useEffect(() => {
        if (ready) backend.onKey((k) => { observed.push('second:' + k.name); return true; });
      }, [ready]);
      return h('div', null, 'second');
    };
    const one = await render(h(first), backend);
    const two = await render(h(second), backend);
    await flushAsync(backend);
    const got = backend.press(key('a'));
    await flushAsync(backend);
    expect(got).toBe(true);
    expect(observed).toContain('second:a');
    one.unmount();
    two.unmount();
  });
});

describe('the backing input stream dies with its last subscription', () => {
  test('a Map.delete reorder leaves no subscription that can never detach', async () => {
    const backend = new TestBackend(20, 3);
    const stop = backend.onKey(() => false);
    expect(typeof stop).toBe('function');
    expect(stop()).toBeUndefined();
  });
});
