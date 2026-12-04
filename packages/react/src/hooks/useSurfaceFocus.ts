import { useContext } from 'react';
import { SurfaceFocusContext } from '../context/surfaceFocusContext.js';

/**
 * Whether the surface this tree renders into holds the keyboard — the answer
 * app chrome needs to follow the focus (an active zone's title band, a hint
 * line). `true` everywhere a backend does not report focus, so it is safe in
 * any app. Inside the tree, components' own focus already follows the surface
 * (`useFocus`); this hook is for the chrome around them.
 */
export function useSurfaceFocus(): boolean {
  return useContext(SurfaceFocusContext);
}
