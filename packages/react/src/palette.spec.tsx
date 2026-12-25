import React from 'react';
import { describe, test, expect } from 'vitest';
import { NAMED_COLORS } from '@flowtty/core';
import { PALETTE, linkInk } from './palette.js';
import { DEFAULT_PROSE_COLORS } from './components/markdown/prose.js';
import { DEFAULT_TOKEN_COLORS } from './components/markdown/highlight/tokenColors.js';
import { render } from './internal/render.js';
import { Link } from './components/Link.js';
import { checkboxMarker } from './components/checkboxMarker.js';
import { TaskList } from './components/TaskList.js';
import { TestBackend, flushAsync } from '@flowtty/core/testing';

describe('PALETTE', () => {
  test('every role is a named ANSI colour, an rgb() or a hex', () => {
    for (const [role, color] of Object.entries(PALETTE)) {
      const ok = (NAMED_COLORS as readonly string[]).includes(color)
        || /^rgb\(\d{1,3},\d{1,3},\d{1,3}\)$/.test(color)
        || /^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/i.test(color);
      expect(ok, `${role} = ${color}`).toBe(true);
    }
  });

  test('linkInk picks the link colour for the scheme, nothing on unknown', () => {
    expect(linkInk('light')).toBe(PALETTE.link);
    expect(linkInk('dark')).toBe(PALETTE.linkOnDark);
    expect(linkInk('unknown')).toBeUndefined();
  });

  test('the values are the literals the components used before (locked here)', () => {
    // A change here is a visible change in every component: say why in the
    // commit, and update this lock with it.
    expect(PALETTE).toEqual({
      success: 'green', error: 'red', warning: 'yellow', info: 'cyan',
      accent: 'magenta', secondary: 'blue', link: 'blue', linkOnDark: 'blueBright',
      focus: 'cyan', highlight: 'white',
      diffAddBg: '#003b00', diffRemoveBg: '#3b0000',
      fieldBg: 'rgb(211,211,211)', fieldFg: 'black', fieldFaded: 'rgb(105,105,105)',
    });
  });

  test('components take their defaults from it: Link, checkboxMarker, TaskList', async () => {
    const backend = new TestBackend(20, 1);
    backend.setColorScheme('light', '#ffffff');
    const r = await render(<Link href="https://example.com">here</Link>, backend);
    await flushAsync(backend);
    expect(backend.lastBuffer!.get(0, 0).style.fg).toBe(PALETTE.link);
    r.unmount();

    expect(checkboxMarker(true, 'brackets').color).toBe(PALETTE.success);

    // The Markdown palettes read from the same table.
    expect(DEFAULT_PROSE_COLORS.link.color).toBe(PALETTE.link);
    expect(DEFAULT_PROSE_COLORS.heading1.color).toBe(PALETTE.accent);
    expect(DEFAULT_TOKEN_COLORS.added.color).toBe(PALETTE.success);
    expect(DEFAULT_TOKEN_COLORS.removed.color).toBe(PALETTE.error);
    expect(DEFAULT_TOKEN_COLORS.keyword.color).toBe(PALETTE.accent);

    const b2 = new TestBackend(20, 2);
    const r2 = await render(
      <TaskList tasks={[{ label: 'a', state: 'success' }, { label: 'b', state: 'error' }]} />, b2);
    await flushAsync(b2);
    expect(b2.lastFrame).toContain('✓');
    expect(b2.lastBuffer!.get(0, 0).style.fg).toBe(PALETTE.success);
    r2.unmount();
  });
});
