import React, { Children, cloneElement, isValidElement, type ReactNode } from 'react';
import type { Key } from '@flowtty/core';
import { Box } from './base/Box.js';
import { Text } from './base/Text.js';
import { useInput } from '../hooks/useInput.js';
import { useFocus } from '../hooks/useFocus.js';
import { useHover } from '../hooks/useHover.js';
import { PALETTE } from '../palette.js';

/** One tab: `value` is what `onChange` reports and what keys a panel child. */
export interface TabItem<T> {
  value: T;
  label: string;
}

export interface TabsProps<T> {
  /** The tabs, in order. */
  tabs: TabItem<T>[];
  /** The active tab (controlled). */
  value: T;
  /** A tab was picked — by ←/→, Home/End, or a click on its label. */
  onChange: (value: T) => void;
  /** Panels, one per tab, keyed by the tab's value — `key={String(value)}`.
   *  Only the active tab's panel is shown; the others stay mounted under
   *  `display="none"`, so their state (a field, a scroll offset) survives a
   *  switch and they are out of layout, paint, hit-testing, focus and input.
   *  A child without a key, or with a key that names no tab, is always shown. */
  children?: ReactNode;
  /** Override focus state. If unset (default), the component reads from the
   *  enclosing FocusGroup. */
  isFocused?: boolean;
}

/** One tab of the bar: `│ Label │` — the active one inverse + bold, the rest
 *  dim. Focused, the bar's `│` separators take `PALETTE.focus` with bold — the
 *  same cyan bold a focused Checkbox or Select wears. */
function TabButton({ label, active, focused, onPick }: {
  label: string; active: boolean; focused: boolean; onPick: () => void;
}): ReactNode {
  const [hovered, hover] = useHover();
  return (
    <Box flexDirection="row" {...hover} onClick={onPick}>
      <Text dim={!focused} color={focused ? PALETTE.focus : undefined} bold={focused} selectable={false}>│</Text>
      {active
        ? <Text inverse bold selectable={false}>{` ${label} `}</Text>
        : <Text dim underline={hovered} selectable={false}>{` ${label} `}</Text>}
    </Box>
  );
}

/**
 * The bar itself: focusable, it owns ←/→, h/l, Home/End and the click. It is a
 * child component so that its `useFocus` registers BEFORE the panel fields:
 * mount order is the tab order, and children register before their parent, so
 * the bar must not be the Tabs component itself.
 */
function TabBar<T>({ tabs, value, onChange, isFocused: explicitFocus }: {
  tabs: TabItem<T>[]; value: T; onChange: (v: T) => void; isFocused?: boolean;
}): ReactNode {
  const { isFocused: ctxFocused, focus, onLayout } = useFocus();
  const isFocused = explicitFocus !== undefined ? explicitFocus : ctxFocused;

  const index = Math.max(0, tabs.findIndex((t) => Object.is(t.value, value)));
  const pick = (i: number) => {
    const t = tabs[i];
    if (t !== undefined && !Object.is(t.value, value)) onChange(t.value);
  };

  useInput((key: Key) => {
    if (tabs.length === 0) return;
    if (key.name === 'left' || key.name === 'h') { pick((index - 1 + tabs.length) % tabs.length); return true; }
    if (key.name === 'right' || key.name === 'l') { pick((index + 1) % tabs.length); return true; }
    if (key.name === 'home') { pick(0); return true; }
    if (key.name === 'end') { pick(tabs.length - 1); return true; }
  }, { isActive: isFocused });

  return (
    <Box flexDirection="row" selectable={false} onLayout={onLayout}>
      {tabs.map((t) => (
        <TabButton key={String(t.value)} label={t.label} active={Object.is(t.value, value)} focused={isFocused} onPick={() => { focus(); pick(tabs.indexOf(t)); }} />
      ))}
      {tabs.length > 0 ? <Text dim={!isFocused} color={isFocused ? PALETTE.focus : undefined} bold={isFocused} selectable={false}>│</Text> : null}
    </Box>
  );
}

/**
 * A tab bar in the ratatui `Tabs` look: `│ a │ b │ c │`, the active tab
 * inverse and bold, focused separators cyan bold. With children, it also swaps
 * the panels below the bar:
 * each child keyed by a tab's value is shown when that tab is active and
 * hidden with `display="none"` otherwise — mounted, so its state survives.
 * Focused: ←/→ (or h/l) move, Home/End jump, a click picks. See
 * docs/components.md (Tabs).
 */
export function Tabs<T>({ tabs, value, onChange, children, isFocused }: TabsProps<T>): ReactNode {
  const known = new Set(tabs.map((t) => String(t.value)));
  const activeKey = String(value);

  return (
    <Box flexDirection="column">
      <TabBar tabs={tabs} value={value} onChange={onChange} isFocused={isFocused} />
      {Children.map(children, (child) => {
        if (!isValidElement(child)) return child;
        const k = child.key === null ? null : String(child.key);
        // Only a child keyed to a tab is switched; anything else always shows.
        if (k === null || !known.has(k)) return cloneElement(child);
        return (
          <Box display={k === activeKey ? 'flex' : 'none'} flexDirection="column">
            {child}
          </Box>
        );
      })}
    </Box>
  );
}
