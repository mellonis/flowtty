import { createElement } from 'react';
import { describe, expect, test } from 'vitest';
import { Box, Text, render } from '@flowtty/react';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import type { Backend } from '@flowtty/core';
import { createComposer } from './index.js';

describe('createComposer', () => {
  test('renders two roots side by side, one per region', async () => {
    const outer = new TestBackend(20, 4);
    const composer = createComposer(outer);
    const left = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 10, height: 4 } } });
    const right = composer.surface({ size: { kind: 'rect', rect: { left: 10, top: 0, width: 10, height: 4 } } });

    const leftRoot = await render(createElement(Box, null, createElement(Text, null, 'left-root!')), left);
    const rightRoot = await render(createElement(Box, null, createElement(Text, null, 'right-root')), right);

    try {
      await flushAsync(outer);

      expect(left.fullScreen).toBe(true);
      expect(right.fullScreen).toBe(true);
      // One 20-column row: the left root owns 0–9, the right root 10–19.
      expect(outer.lastFrame).toBe('left-root!right-root');
      expect(outer.lastBuffer!.get(0, 0).char).toBe('l');
      expect(outer.lastBuffer!.get(9, 0).char).toBe('!');
      expect(outer.lastBuffer!.get(10, 0).char).toBe('r');
      expect(outer.lastBuffer!.get(19, 0).char).toBe('t');
    } finally {
      leftRoot.unmount();
      rightRoot.unmount();
      composer.dispose();
    }
  });

  test('surfaces forward bell/notify/copy to the outer backend, one write per screen', () => {
    const calls: string[] = [];
    const outer: Backend = {
      size: () => ({ width: 20, height: 4 }),
      draw: () => {},
      bell: () => { calls.push('bell'); },
      notify: (title, body) => { calls.push(`notify:${title}:${body ?? ''}`); },
      copy: (text) => { calls.push(`copy:${text}`); return true; },
      printStatic: (lines) => { calls.push(`printStatic:${lines.join(',')}`); },
      suspend: () => { calls.push('suspend'); },
      resume: () => { calls.push('resume'); },
    };
    const composer = createComposer(outer);
    const surface = composer.surface({ size: { kind: 'rect', rect: { left: 0, top: 0, width: 8, height: 2 } } });

    surface.bell?.();
    surface.notify?.('title', 'body');
    const copied = surface.copy?.('hello') ?? false;
    surface.printStatic?.(['a', 'b']);
    surface.suspend?.();
    surface.resume?.();

    expect(copied).toBe(true);
    expect(calls).toEqual([
      'bell',
      'notify:title:body',
      'copy:hello',
      'printStatic:a,b',
      'suspend',
      'resume',
    ]);

    // A disposed surface is silent: no forwarding, and copy reports nothing written.
    surface.dispose?.();
    surface.bell?.();
    surface.notify?.('title');
    expect(surface.copy?.('after') ?? false).toBe(false);
    surface.printStatic?.(['c']);
    surface.suspend?.();
    surface.resume?.();
    expect(calls).toHaveLength(6);

    composer.dispose();
  });
});
