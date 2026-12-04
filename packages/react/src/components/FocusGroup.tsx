import React from "react";
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { FocusContext, FocusedIdContext, type FocusGroupApi } from '../context/focusContext.js';
import { useInput } from '../hooks/useInput.js';

export interface FocusGroupProps {
  /** When false, the group doesn't react to Tab/Shift-Tab (e.g., backgrounded by a
   *  higher dialog). Default true. */
  isActive?: boolean;
  /** When true (default), Tab at the group's edges wraps to the other end and is
   *  consumed — today's behaviour. When false, Tab at an edge is left
   *  UNCONSUMED so an enclosing layer can move focus past this tree (a composer
   *  stitching several trees into one tab order); inside the group Tab still
   *  moves and is consumed. A tree's outermost group sets this. */
  loopFocus?: boolean;
  children?: ReactNode;
}

/** Manages a list of focusable descendants. The first to register is auto-focused.
 *  Tab cycles forward, Shift-Tab backward. Mount order = tab order (v1). */
export function FocusGroup({ isActive = true, loopFocus = true, children }: FocusGroupProps): ReactNode {
  // Ordered list of registered ids — append on register, filter on unregister.
  const idsRef = useRef<string[]>([]);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  // Keep a ref to the latest focusedId so the stable isFocused callback can
  // read it without being a dep of the api memo.
  const focusedIdRef = useRef<string | null>(null);
  focusedIdRef.current = focusedId;
  // Who moved the focus last: the user (Tab, a click) or the group itself
  // (auto-focus, an unmount). Read through the api, see `focusedByUser`.
  const byUserRef = useRef(false);

  const register = useCallback((id: string) => {
    if (idsRef.current.includes(id)) return;
    idsRef.current = [...idsRef.current, id];
    // Auto-focus the first registrant.
    setFocusedId((current) => {
      if (current !== null) return current;
      byUserRef.current = false;
      return id;
    });
  }, []);

  const unregister = useCallback((id: string) => {
    const prev = idsRef.current;
    const idx = prev.indexOf(id);
    idsRef.current = prev.filter((x) => x !== id);
    setFocusedId((current) => {
      if (current !== id) return current;
      // Focused item unmounted — move focus to the sibling that slid into the
      // vacated slot (the next one), not back to the first. If the removed item
      // was last, fall back to the new last item; if none remain, clear focus.
      const remaining = idsRef.current;
      byUserRef.current = false;
      if (remaining.length === 0) return null;
      return remaining[Math.min(idx, remaining.length - 1)] ?? null;
    });
  }, []);

  // isFocused reads from the ref so it has no deps and never changes reference.
  // This keeps api stable across focus updates, preventing consumer useEffects
  // (registration effects) from re-running on every Tab keypress.
  const isFocused = useCallback(
    (id: string) => focusedIdRef.current === id,
    [], // intentionally empty — reads latest state via ref
  );

  // api is stable for the lifetime of the group (all deps are stable).
  // Consumers' useFocus useEffects depend on this object; stability means
  // effects only re-run when the FocusGroup itself mounts/unmounts, NOT on
  // every focus change.
  // A click on a focusable asks for it by id; an id that never registered
  // (a component outside the group, a stale one) is ignored.
  const focus = useCallback((id: string) => {
    if (!idsRef.current.includes(id)) return;
    byUserRef.current = true;
    setFocusedId(id);
  }, []);
  const focusedByUser = useCallback(() => byUserRef.current, []);

  const api = useMemo<FocusGroupApi>(
    () => ({ register, unregister, isFocused, focus, focusedByUser }),
    [register, unregister, isFocused, focus, focusedByUser],
  );

  useInput((key) => {
    if (key.name !== 'tab') return;
    const ids = idsRef.current;
    // Nothing to move to — one focusable, or none — is not the group's Tab.
    if (ids.length < 2) return;
    // At an edge, a non-looping group leaves the Tab for the enclosing layer
    // (the composer's ring). Inside the group Tab always moves and is consumed.
    if (!loopFocus) {
      const at = Math.max(0, ids.indexOf(focusedIdRef.current ?? ''));
      if (key.shift ? at === 0 : at === ids.length - 1) return;
    }
    byUserRef.current = true;
    setFocusedId((current) => {
      const idx = current ? ids.indexOf(current) : 0;
      const next = key.shift
        ? (idx - 1 + ids.length) % ids.length
        : (idx + 1) % ids.length;
      return ids[next] ?? null;
    });
    return true; // focus moved: nobody behind the group sees the Tab
  }, { isActive });

  // Provide two contexts:
  // 1. FocusContext (stable api) — consumers subscribe for register/unregister only.
  // 2. FocusedIdContext (volatile) — consumers subscribe to re-render on focus changes.
  return (
    <FocusContext.Provider value={api}>
      <FocusedIdContext.Provider value={focusedId}>
        {children}
      </FocusedIdContext.Provider>
    </FocusContext.Provider>
  );
}
