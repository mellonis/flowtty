import React, { Fragment, useEffect, useMemo, type ReactNode } from 'react';
import type { PortalTarget } from '@flowtty/core/host';
import { usePortalHost } from '../internal/portal-layout.js';

/**
 * A seam in the tree: children lay out against `props.target.size()` in their
 * own Yoga root and paint into `target.draw(...)` — never into the opener's
 * frame. Pixels move, ownership does not: state, props, context, `useInput`
 * and error boundaries stay in the tree that opened the portal (React's
 * `createPortal` shape — the children are still this component's React
 * children, only their host-parent is another container).
 *
 * Without a `target` the children render in place in the parent's geometry —
 * today's behaviour, literally the same host tree and the same bytes.
 *
 * A click inside portaled content reaches this tree's `onClick` handlers: the
 * render root's mouse controller hit-tests the portal roots too, mapping
 * pointer coordinates through `target.origin?.()`. See docs/input.md.
 */
export function Portal(props: { target?: PortalTarget; children?: ReactNode }): React.JSX.Element | null {
  const host = usePortalHost();
  const target = props.target;
  // One portal root per target in this tree, shared by every Portal naming
  // it. Released on unmount (or when the target changes): the Yoga nodes of
  // the subtree go with React's own removeChildFromContainer frees.
  const surface = useMemo(
    () => (host !== null && target !== undefined ? host.layout.acquire(target) : null),
    [host, target],
  );
  useEffect(() => {
    return () => {
      if (host !== null && target !== undefined) host.layout.release(target);
    };
  }, [host, target]);
  // No target (or no render root to draw through — renderToString): the
  // children render in place. Same component, same bytes, one code path.
  if (surface === null || host === null) return <Fragment>{props.children}</Fragment>;
  return host.createPortal(props.children ?? null, surface.container);
}
