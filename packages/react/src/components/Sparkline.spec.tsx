import React from 'react';
import { describe, expect, test } from 'vitest';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import { render } from '../internal/render.js';
import { Box } from './base/Box.js';
import { Sparkline } from './Sparkline.js';

describe('Sparkline', () => {
  test('one block per value, scaled to min..max, eight heights ▁▂▃▄▅▆▇█', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(<Sparkline values={[0, 0.5, 1]} min={0} max={1} />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame.split('\n')[0]!.trimEnd()).toBe('▁▅█');
    r.unmount();
  });

  test('without min/max it scales to its own values; a flat series sits mid-height', async () => {
    const a = new TestBackend(20, 1);
    const r1 = await render(<Sparkline values={[2, 3, 3, 7, 9, 6, 4, 8, 11, 9, 9, 12]} />, a);
    await flushAsync(a);
    expect(a.lastFrame.split('\n')[0]!.trimEnd()).toBe('▁▂▂▅▆▄▂▅▇▆▆█');
    r1.unmount();

    const b = new TestBackend(20, 1);
    const r2 = await render(<Sparkline values={[5, 5, 5, 5]} />, b);
    await flushAsync(b);
    expect(b.lastFrame.split('\n')[0]!.trimEnd()).toBe('▄▄▄▄');
    r2.unmount();
  });

  test('width buckets a longer series, keeping each bucket\'s peak', async () => {
    const backend = new TestBackend(20, 1);
    const r = await render(<Sparkline values={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]} width={5} />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame.split('\n')[0]!.trimEnd()).toBe('▁▃▅▆█');
    r.unmount();
  });

  test('color inks the blocks; no color leaves them in the surrounding ink', async () => {
    const a = new TestBackend(20, 1);
    const r1 = await render(<Sparkline values={[0, 1]} color="cyan" />, a);
    await flushAsync(a);
    expect(a.lastBuffer!.get(0, 0).style.fg).toBe('cyan');
    expect(a.lastBuffer!.get(1, 0).style.fg).toBe('cyan');
    r1.unmount();

    const b = new TestBackend(20, 1);
    const r2 = await render(<Sparkline values={[0, 1]} />, b);
    await flushAsync(b);
    expect(b.lastBuffer!.get(0, 0).style.fg).toBeUndefined();
    r2.unmount();
  });

  test('an empty series draws nothing; a label rides beside it in a row box', async () => {
    const a = new TestBackend(20, 1);
    const r1 = await render(<Sparkline values={[]} />, a);
    await flushAsync(a);
    expect(a.lastFrame.trim()).toBe('');
    r1.unmount();

    const b = new TestBackend(30, 1);
    const r2 = await render(
      <Box flexDirection="row"><Box dim>build </Box><Sparkline values={[0, 1]} /></Box>, b);
    await flushAsync(b);
    expect(b.lastFrame.split('\n')[0]!.trimEnd()).toBe('build ▁█');
    r2.unmount();
  });
});
