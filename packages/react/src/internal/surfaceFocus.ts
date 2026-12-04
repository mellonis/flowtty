import { createElement, useEffect, useState, type ReactNode } from 'react';
import type { Backend } from '@flowtty/core';
import { SurfaceFocusContext } from '../context/surfaceFocusContext.js';

/** The backend shape the provider needs: both focus members present. */
export type FocusableBackend = Backend & {
  isFocused(): boolean;
  onFocusChange(handler: () => void): () => void;
};

/**
 * Keeps a tree's view of "does the keyboard reach this surface" in sync with
 * its backend. Rendered only for a backend that reports focus; a single-root
 * backend never sees it and its tree keeps the default `true`.
 */
export function SurfaceFocusProvider(
  { backend, children }: { backend: FocusableBackend; children?: ReactNode },
): ReactNode {
  const [focused, setFocused] = useState(() => backend.isFocused());
  useEffect(() => {
    // Re-read at subscribe time: the answer may have flipped between the
    // first render and this effect.
    setFocused(backend.isFocused());
    return backend.onFocusChange(() => setFocused(backend.isFocused()));
  }, [backend]);
  return createElement(SurfaceFocusContext.Provider, { value: focused }, children);
}
