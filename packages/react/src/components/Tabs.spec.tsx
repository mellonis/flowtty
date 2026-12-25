import React, { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { TestBackend, flushAsync } from '@flowtty/core/testing';
import { render } from '../internal/render.js';
import { Box } from './base/Box.js';
import { Text } from './base/Text.js';
import { FocusGroup } from './FocusGroup.js';
import { TextInput } from './TextInput.js';
import { Tabs, type TabItem } from './Tabs.js';
import { useInput } from '../hooks/useInput.js';
import { useFocus } from '../hooks/useFocus.js';

const TABS: TabItem<string>[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'config', label: 'Config' },
  { value: 'logs', label: 'Logs' },
];

/** A controlled Tabs with its state in the fixture. */
function Harness({ initial = 'overview', onChange, children, inGroup = false }: {
  initial?: string; onChange?: (v: string) => void; children?: React.ReactNode; inGroup?: boolean;
}) {
  const [v, setV] = useState(initial);
  const el = (
    <Tabs tabs={TABS} value={v} onChange={(n) => { setV(n); onChange?.(n); }}>
      {children}
    </Tabs>
  );
  return inGroup ? <FocusGroup><Box flexDirection="column">{el}</Box></FocusGroup> : el;
}

describe('Tabs', () => {
  test('draws the ratatui bar: separators, the active tab inverse + bold, the rest dim', async () => {
    const backend = new TestBackend(40, 4);
    const r = await render(<Harness />, backend);
    await flushAsync(backend);
    expect(backend.lastFrame.split('\n')[0]!.trimEnd()).toBe('│ Overview │ Config │ Logs │');
    const buf = backend.lastBuffer!;
    // No FocusGroup: `useFocus` reports always-focused, so the bar wears the
    // focus highlight — cyan bold separators.
    // " Overview " starts at col 1 (after the first separator); its leading
    // space is inverse, bold.
    expect(buf.get(1, 0).style).toMatchObject({ inverse: true, bold: true });
    expect(buf.get(1, 0).style.dim).toBeFalsy();
    expect(buf.get(0, 0).style).toMatchObject({ fg: 'cyan', bold: true });
    // " Config " (col 12) is dim and not inverse.
    expect(buf.get(12, 0).style.dim).toBe(true);
    expect(buf.get(12, 0).style.inverse).toBeFalsy();
    r.unmount();
  });

  test('←/→ (and h/l) move and wrap; Home/End jump; the key that moved is consumed', async () => {
    const onChange = vi.fn();
    const backend = new TestBackend(40, 4);
    const r = await render(<Harness onChange={onChange} />, backend);
    await flushAsync(backend);
    expect(backend.press({ name: 'right' })).toBe(true);
    await flushAsync(backend);
    expect(onChange).toHaveBeenLastCalledWith('config');
    expect(backend.press({ name: 'left' })).toBe(true);
    await flushAsync(backend);
    expect(onChange).toHaveBeenLastCalledWith('overview');
    expect(backend.press({ name: 'left' })).toBe(true);   // wraps to the last tab
    await flushAsync(backend);
    expect(onChange).toHaveBeenLastCalledWith('logs');
    expect(backend.press({ name: 'home' })).toBe(true);
    await flushAsync(backend);
    expect(onChange).toHaveBeenLastCalledWith('overview');
    expect(backend.press({ name: 'end' })).toBe(true);
    await flushAsync(backend);
    expect(onChange).toHaveBeenLastCalledWith('logs');
    // A key Tabs does not own falls through.
    expect(backend.press({ name: 'a' })).toBe(false);
    r.unmount();
  });

  test('focused, the bar\'s separators are cyan bold — the focus is visible', async () => {
    const backend = new TestBackend(40, 4);
    const r = await render(<Harness inGroup />, backend);
    await flushAsync(backend);
    const buf = backend.lastBuffer!;
    // The bar is "│ Overview │ Config │ Logs │": separators at cols 0, 11, 20, 27.
    expect(buf.get(0, 0).char).toBe('│');
    for (const x of [0, 11, 20, 27]) {
      expect(buf.get(x, 0).style, `separator at col ${x}`).toMatchObject({ fg: 'cyan', bold: true });
      expect(buf.get(x, 0).style.dim, `separator at col ${x} dim`).toBeFalsy();
    }
    r.unmount();

    // Another focusable in the SAME group takes focus: the bar's chrome goes dim.
    const b2 = new TestBackend(40, 4);
    const r2 = await render(
      <FocusGroup>
        <Box flexDirection="column">
          <TextInput value="" onChange={() => {}} />
          <Tabs tabs={TABS} value="overview" onChange={() => {}} />
        </Box>
      </FocusGroup>,
      b2,
    );
    await flushAsync(b2);
    const buf2 = b2.lastBuffer!;
    const row = b2.lastFrame.split('\n').findIndex((l) => l.includes('│ Overview │'));
    expect(row, 'no tab bar in the frame').toBeGreaterThan(-1);
    expect(buf2.get(0, row).style.dim).toBe(true);
    expect(buf2.get(0, row).style.fg).toBeUndefined();
    r2.unmount();
  });

  test('keys are ignored while unfocused', async () => {
    const onChange = vi.fn();
    const backend = new TestBackend(40, 2);
    const r = await render(
      <FocusGroup>
        <Box flexDirection="column">
          <TextInput value="" onChange={() => {}} />
          <Tabs tabs={TABS} value="overview" onChange={onChange} />
        </Box>
      </FocusGroup>,
      backend,
    );
    await flushAsync(backend);
    backend.press({ name: 'right' });
    await flushAsync(backend);
    expect(onChange).not.toHaveBeenCalled();
    r.unmount();
  });

  test('a click on a tab label picks it and focuses the bar', async () => {
    const onChange = vi.fn();
    const backend = new TestBackend(40, 4);
    const r = await render(<Harness onChange={onChange} />, backend);
    await flushAsync(backend);
    // " Config " starts at col 12: col 14 is inside it.
    backend.press({ name: 'mousedown', x: 14, y: 0, button: 'left' });
    backend.press({ name: 'mouseup', x: 14, y: 0, button: 'left' });
    await flushAsync(backend);
    expect(onChange).toHaveBeenLastCalledWith('config');
    r.unmount();
  });

  test('panels: only the active tab\'s child shows; the others are display="none" — hidden but mounted', async () => {
    const backend = new TestBackend(40, 4);
    const r = await render(
      <Harness inGroup>
        <Text key="overview">overview body</Text>
        <Text key="config">config body</Text>
      </Harness>,
      backend,
    );
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('overview body');
    expect(backend.lastFrame).not.toContain('config body');
    backend.press({ name: 'right' });
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('config body');
    expect(backend.lastFrame).not.toContain('overview body');
    r.unmount();
  });

  test('a hidden panel keeps its state: the field in it still holds its text when shown again', async () => {
    const backend = new TestBackend(40, 4);
    function Field() {
      const [v, setV] = useState('kept');
      return <TextInput value={v} onChange={setV} />;
    }
    const r = await render(
      <Harness inGroup initial="config">
        <Text key="overview">overview body</Text>
        <Field key="config" />
      </Harness>,
      backend,
    );
    await flushAsync(backend);
    // The bar is focused first; Tab reaches the visible field.
    expect(backend.press({ name: 'tab' })).toBe(true);
    await flushAsync(backend);
    backend.press({ name: 'x' });
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('keptx');
    // Switch away by clicking the Overview tab (row 0, col 4 is inside " Overview ").
    backend.press({ name: 'mousedown', x: 4, y: 0, button: 'left' });
    backend.press({ name: 'mouseup', x: 4, y: 0, button: 'left' });
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('overview body');
    expect(backend.lastFrame).not.toContain('keptx');
    // Back to Config: the field still holds its text — it was hidden, not unmounted.
    backend.press({ name: 'mousedown', x: 14, y: 0, button: 'left' });
    backend.press({ name: 'mouseup', x: 14, y: 0, button: 'left' });
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('keptx');
    r.unmount();
  });

  test('a hidden panel is out of focus and input: Tab skips its field, its useInput is muted', async () => {
    const heard = vi.fn();
    function Panel() {
      const { isFocused } = useFocus();
      useInput(heard);
      return <Text>{isFocused ? 'focused' : 'unfocused'}</Text>;
    }
    const backend = new TestBackend(40, 4);
    const r = await render(
      <Harness inGroup>
        <Text key="overview">overview body</Text>
        <Panel key="config" />
      </Harness>,
      backend,
    );
    await flushAsync(backend);
    // Only the bar is focusable: Tab has nowhere to go, so it is not consumed.
    expect(backend.press({ name: 'tab' })).toBe(false);
    await flushAsync(backend);
    // Keys do not reach the hidden panel's handler.
    backend.press({ name: 'x' });
    await flushAsync(backend);
    expect(heard).not.toHaveBeenCalled();
    // Shown, the panel's field joins the focus order and hears keys.
    backend.press({ name: 'right' });
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('unfocused');
    expect(backend.press({ name: 'tab' })).toBe(true);
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('focused');
    backend.press({ name: 'x' });
    await flushAsync(backend);
    expect(heard).toHaveBeenCalled();
    r.unmount();
  });

  test('a focused field that becomes hidden hands focus on (unregisters), never keeps keys', async () => {
    const heard = vi.fn();
    function Field() {
      const { isFocused } = useFocus();
      useInput(heard);
      return <Text>{isFocused ? 'field focused' : 'field'}</Text>;
    }
    const backend = new TestBackend(40, 4);
    const r = await render(
      <Harness inGroup initial="config">
        <Field key="config" />
        <Text key="overview">overview body</Text>
      </Harness>,
      backend,
    );
    await flushAsync(backend);
    expect(backend.press({ name: 'tab' })).toBe(true);   // focus the field
    await flushAsync(backend);
    heard.mockClear();
    backend.press({ name: 'mousedown', x: 4, y: 0, button: 'left' });   // click Overview tab
    backend.press({ name: 'mouseup', x: 4, y: 0, button: 'left' });
    await flushAsync(backend);
    expect(backend.lastFrame).toContain('overview body');
    backend.press({ name: 'z' });
    await flushAsync(backend);
    expect(heard).not.toHaveBeenCalled();   // hidden → muted
    r.unmount();
  });
});
