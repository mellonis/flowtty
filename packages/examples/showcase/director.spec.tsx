import React, { useState } from 'react';
import { describe, test, expect } from 'vitest';
import { render, Text, TextInput, useInput } from '@flowtty/react';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import { ScriptedBackend, play, type, press, paste, wait, waitFor, mouse } from './director.js';

function Probe() {
  const [value, setValue] = useState('');
  const [log, setLog] = useState<string[]>([]);
  useInput((key) => { if (key.name === 'f2') setTimeout(() => setLog((l) => [...l, 'late']), 40); });
  return (
    <>
      <TextInput value={value} onChange={setValue} isFocused onSubmit={(v) => setLog((l) => [...l, `sent:${v}`])} />
      <Text>{log.join(' ')}</Text>
    </>
  );
}

describe('showcase director', () => {
  test('types, presses and pastes into the app through the wrapped backend', async () => {
    const inner = new TestBackend(30, 3);
    const backend = new ScriptedBackend(inner);
    const app = await render(<Probe />, backend);
    await play(backend, [type('hi'), paste(' there'), press('return')], { speed: Infinity });
    await flushAsync(inner);
    expect(inner.lastFrame).toContain('sent:hi there');
    app.unmount();
  });

  test('mouse points are relative to the origin the caller gives — a centered frame moves with its window', async () => {
    const inner = new TestBackend(30, 3);
    const backend = new ScriptedBackend(inner);
    const seen: string[] = [];
    function Spy() { useInput((key) => { if (key.name.startsWith('mouse')) seen.push(`${key.name}@${key.x},${key.y}`); }); return null; }
    const app = await render(<Spy />, backend);
    await play(backend, [mouse([{ kind: 'down', x: 1, y: 1 }, { kind: 'up', x: 4, y: 2 }])], { speed: Infinity, origin: () => ({ x: 2, y: 1 }) });
    expect(seen).toEqual(['mousedown@3,2', 'mouseup@6,3']);
    app.unmount();
  });

  test('waitFor blocks until the app shows the text on its own clock', async () => {
    const inner = new TestBackend(30, 3);
    const backend = new ScriptedBackend(inner);
    const app = await render(<Probe />, backend);
    await play(backend, [press('f2'), waitFor('late'), type('x')], { speed: Infinity });
    await flushAsync(inner);
    expect(inner.lastFrame).toContain('late');
    app.unmount();
  });

  test('a waitFor that never comes true throws with the last frame', async () => {
    const backend = new ScriptedBackend(new TestBackend(30, 3));
    const app = await render(<Probe />, backend);
    await expect(play(backend, [waitFor('never', 60)], { speed: Infinity })).rejects.toThrow(/never/);
    app.unmount();
  });

  test('real keys still reach the app and are reported to onRealKey; injected ones are not', async () => {
    const inner = new TestBackend(30, 3);
    const backend = new ScriptedBackend(inner);
    const real: string[] = [];
    backend.onRealKey = (k) => real.push(k.name);
    const app = await render(<Probe />, backend);
    inner.type('a');
    await play(backend, [type('b'), wait(1)], { speed: Infinity });
    await flushAsync(inner);
    expect(inner.lastFrame).toContain('ab');
    expect(real).toEqual(['a']);
    app.unmount();
  });

  test('a paused tour ends when the signal aborts — the gate does not hang the play', async () => {
    const inner = new TestBackend(30, 3);
    const backend = new ScriptedBackend(inner);
    const app = await render(<Probe />, backend);
    const abort = new AbortController();
    // A gate that never resolves: paused and nobody presses play again.
    const playing = play(backend, [type('ab')], { speed: Infinity, gate: () => new Promise<void>(() => {}), signal: abort.signal });
    await flushAsync(inner);
    abort.abort();
    await expect(Promise.race([
      playing.then(() => 'done'),
      new Promise((resolve) => setTimeout(() => resolve('hung'), 500)),
    ])).resolves.toBe('done');
    app.unmount();
  });

  test('the gate pauses playback between keys', async () => {
    const inner = new TestBackend(30, 3);
    const backend = new ScriptedBackend(inner);
    const app = await render(<Probe />, backend);
    let open!: () => void;
    let gate: Promise<void> = Promise.resolve();
    const playing = play(backend, [type('ab')], { speed: Infinity, gate: () => gate });
    gate = new Promise<void>((resolve) => { open = resolve; }); // pause right after the script starts
    await flushAsync(inner);
    const whilePaused = inner.lastFrame;
    open();
    await playing;
    await flushAsync(inner);
    expect(whilePaused.trim().length).toBeLessThan(2);
    expect(inner.lastFrame).toContain('ab');
    app.unmount();
  });
});
