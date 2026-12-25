import React from 'react';
import { describe, test, expect } from 'vitest';
import { render } from '../internal/render.js';
import { Link } from './Link.js';
import { TestBackend, flushAsync } from '@flowtty/core/testing';

// A test surface that advertises OSC 8 support, so <Link> takes the clickable path.
class LinkCapableBackend extends TestBackend {
  hyperlinks = true;
}

// Find the style of the first cell whose char matches `ch` in the last buffer.
function styleOf(backend: TestBackend, ch: string) {
  const buf = backend.lastBuffer!;
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      if (buf.get(x, y).char === ch) return buf.get(x, y).style;
    }
  }
  return undefined;
}

describe('Link', () => {
  test('on a hyperlink-capable backend, sets the OSC 8 link on the label cells', async () => {
    const backend = new LinkCapableBackend(40, 3);
    const r = await render(<Link href="http://example.com">docs</Link>, backend);
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('docs');
    // The URL rides in the cell Style, not on screen.
    expect(backend.lastFrame).not.toContain('example.com');
    const s = styleOf(backend, 'd');
    expect(s?.link).toBe('http://example.com');
    expect(s?.underline).toBe(true);
    // Scheme unknown: the surrounding ink shows through — the terminal picked it
    // to contrast with its ground. Underline and OSC 8 still say "link".
    expect(s?.fg).toBeUndefined();
    r.unmount();
  });

  test('link ink follows the terminal scheme: blue on light, blueBright on dark', async () => {
    const light = new LinkCapableBackend(40, 3);
    light.setColorScheme('light', '#ffffff');
    const rl = await render(<Link href="http://example.com">docs</Link>, light);
    await flushAsync(light);
    expect(styleOf(light, 'd')?.fg).toBe('blue');
    rl.unmount();

    const dark = new LinkCapableBackend(40, 3);
    dark.setColorScheme('dark', '#1e1e1e');
    const rd = await render(<Link href="http://example.com">docs</Link>, dark);
    await flushAsync(dark);
    expect(styleOf(dark, 'd')?.fg).toBe('blueBright');
    rd.unmount();
  });

  test('an explicit color wins over the scheme ink, on either scheme', async () => {
    const dark = new LinkCapableBackend(40, 3);
    dark.setColorScheme('dark', '#1e1e1e');
    const r = await render(<Link href="http://example.com" color="cyan">docs</Link>, dark);
    await flushAsync(dark);
    expect(styleOf(dark, 'd')?.fg).toBe('cyan');
    r.unmount();
  });

  test('the fallback path (no OSC 8) takes the same scheme ink', async () => {
    const light = new TestBackend(40, 3);
    light.setColorScheme('light', '#ffffff');
    const r = await render(<Link href="http://example.com">docs</Link>, light);
    await flushAsync(light);
    expect(styleOf(light, 'd')?.fg).toBe('blue');
    expect(styleOf(light, 'd')?.underline).toBe(true);
    r.unmount();
  });

  test('without hyperlink support, falls back to label + visible URL', async () => {
    const backend = new TestBackend(40, 3);
    const r = await render(<Link href="http://example.com">docs</Link>, backend);
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('docs');
    expect(backend.lastFrame).toContain('(http://example.com)');
    // No OSC 8 link is set on the cells when unsupported.
    expect(styleOf(backend, 'd')?.link).toBeUndefined();
    r.unmount();
  });

  test('no fallback URL when the label already equals the href', async () => {
    const backend = new TestBackend(40, 3);
    const r = await render(<Link href="http://x.dev" />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('http://x.dev');
    // The URL appears once (as the label), not again in parentheses.
    expect(backend.lastFrame).not.toContain('(http://x.dev)');
    r.unmount();
  });

  test('showUrlFallback={false} suppresses the visible URL suffix', async () => {
    const backend = new TestBackend(40, 3);
    const r = await render(<Link href="http://example.com" showUrlFallback={false}>docs</Link>, backend);
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('docs');
    expect(backend.lastFrame).not.toContain('example.com');
    r.unmount();
  });
});
