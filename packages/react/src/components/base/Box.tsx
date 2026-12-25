import { createElement, useContext, useMemo, useRef, type ReactNode } from 'react';
import type { BoxProps } from '@flowtty/core';
import { InputContext, createMutedSource, type InputSource } from '../../context/inputContext.js';
import { HiddenContext } from '../../context/hiddenContext.js';
import { hostBox } from './mouseScope.js';

// `inert` drops a subtree out of input dispatch without affecting layout or
// paint. The muting source is created once per box and reads the flag at
// delivery, so flipping `inert` never resubscribes the subtree's handlers —
// which would move them behind handlers that did not resubscribe.
// See docs/input.md (keys and useInput).
function InertScope({ inert, children }: { inert: boolean; children?: ReactNode }): ReactNode {
  const outer = useContext(InputContext);
  const inertRef = useRef(inert);
  inertRef.current = inert;
  const source = useMemo<InputSource>(() => createMutedSource(outer, () => inertRef.current), [outer]);
  return createElement(InputContext.Provider, { value: source }, children);
}

// `display="none"` removes a subtree from layout, paint and hit-testing in
// core. On the React side it must also leave focus and the keyboard: a hidden
// panel's field is not reached by Tab (`useFocus` reads HiddenContext) and its
// `useInput` is muted here. The scope — one muting source for the box's life,
// same as `inert` — keeps the element type the same whether the box is shown
// or hidden, so flipping `display` never remounts the subtree and its state
// survives. See docs/layout.md (Display).
function HiddenScope({ hidden, children }: { hidden: boolean; children?: ReactNode }): ReactNode {
  const outerHidden = useContext(HiddenContext);
  const outerInput = useContext(InputContext);
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const isHidden = outerHidden || hidden;
  const source = useMemo<InputSource>(() => createMutedSource(outerInput, () => hiddenRef.current), [outerInput]);
  // One source for the box's whole life — providing `outerInput` while shown
  // and `source` while hidden would swap the provider value and make every
  // `useInput` inside resubscribe (the hazard createMutedSource exists to
  // avoid; same pattern as InertScope). `source.isMuted` chains the outer's,
  // so a hidden ancestor mutes this subtree too.
  return createElement(
    HiddenContext.Provider,
    { value: isHidden },
    createElement(InputContext.Provider, { value: source }, children),
  );
}

export function Box({ children, inert, ...rest }: BoxProps & { children?: ReactNode; inert?: boolean }): ReactNode {
  let node = hostBox(rest, children);
  // A box that never says anything about `inert` / `display` stays hook-free:
  // there are thousands of them. One that does gets scopes that live as long as
  // it does — and that keep their element type while the flag flips, so the
  // subtree underneath is never remounted for it.
  if (inert !== undefined) node = createElement(InertScope, { inert }, node);
  if ('display' in rest) node = createElement(HiddenScope, { hidden: rest.display === 'none' }, node);
  return node;
}
