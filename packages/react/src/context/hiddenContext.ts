import { createContext, type Context } from 'react';

/**
 * Whether this subtree sits under `<Box display="none">`. A hidden box leaves
 * layout, paint and hit-testing (core does that); this carries the same fact to
 * the React side: `useFocus` does not register a focusable there and reports it
 * unfocused, and the box mutes the subtree's input — so a hidden panel's field
 * is not reached by Tab, does not take keys, and keeps its state for when it
 * is shown again. See docs/layout.md (Display).
 */
export const HiddenContext: Context<boolean> = createContext(false);
