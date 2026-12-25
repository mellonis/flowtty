import React from "react";
import type { ReactNode } from 'react';
import { Box } from './base/Box.js';
import { useInput } from '../hooks/useInput.js';
import { useFocus } from '../hooks/useFocus.js';
import { useHover } from '../hooks/useHover.js';
import { PALETTE } from '../palette.js';

export interface ButtonProps {
  /** Button label. */
  label: string;
  /** Optional shortcut key (e.g., 'o', 'return'). When pressed anywhere in the
   *  surrounding input scope, the button fires (even if not focused). Rendered
   *  as a dim hint after the label. */
  shortcut?: string;
  /** Called when the button is activated — via Enter when focused, OR via the
   *  shortcut key (anywhere in input scope). */
  onPress: () => void;
}

export function Button({ label, shortcut, onPress }: ButtonProps): ReactNode {
  const { isFocused, focus, onLayout } = useFocus();
  const [hovered, hover] = useHover();

  useInput((key) => {
    if ((isFocused && key.name === 'return') || (shortcut !== undefined && key.name === shortcut)) {
      onPress();
      return true; // pressed: nobody behind the button sees the key
    }
  });

  // Visual: `[ label ]` plus dim `shortcut` after. Focused → PALETTE.focus
  // (cyan) + bold — the same look a focused Checkbox or the Tabs bar wears;
  // `inverse` stays for chosen / active states (a Table row, a Tabs tab), not
  // for focus. Under the pointer → underlined, over the focus look when both
  // hold. The hover props ride on the box that already takes the click. See
  // docs/input.md (clicks and hover).
  return (
    <Box flexDirection="row" onLayout={onLayout}>
      <Box bold={isFocused} color={isFocused ? PALETTE.focus : undefined} underline={hovered} {...hover} onClick={() => { focus(); onPress(); }}>{`[ ${label} ]`}</Box>
      {shortcut ? <Box dim>{` (${shortcut})`}</Box> : null}
    </Box>
  );
}
