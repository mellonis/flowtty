import React, { Fragment, useLayoutEffect, useMemo, type ReactNode } from 'react';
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
  // The shared per-target surface (one Yoga root per target). The lookup is an
  // idempotent cache the portal element needs at render time; the REGISTRY
  // side — what is drawn — is commit-paired below.
  const surface = useMemo(
    () => (host !== null && target !== undefined ? host.layout.containerFor(target) : null),
    [host, target],
  );
  // Registration runs in the commit (a layout effect) and is undone in the
  // matching cleanup: a render React throws away mid-tree runs neither, so a
  // discarded `<Portal>` cannot leave an entry behind that keeps painting an
  // empty frame into the live target. The yoga nodes of the subtree go with
  // React's own removeChildFromContainer frees when the children unmount.
  useLayoutEffect(() => {
    if (host === null || target === undefined) return;
    host.layout.attach(target);
    return () => {
      host.layout.detach(target);
    };
  }, [host, target]);
  // No target (or no render root to draw through — renderToString): the
  // children render in place. Same component, same bytes, one code path.
  if (surface === null || host === null) return <Fragment>{props.children}</Fragment>;
  return host.createPortal(props.children ?? null, surface.container);
}
