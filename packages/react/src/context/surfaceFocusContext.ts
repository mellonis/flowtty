import { createContext, type Context } from 'react';

/**
 * Whether the backend this tree renders into holds the keyboard. `true` by
 * default: a backend that does not report focus (every single-root app) leaves
 * the tree exactly as it was before composing surfaces existed.
 */
export const SurfaceFocusContext: Context<boolean> = createContext(true);
