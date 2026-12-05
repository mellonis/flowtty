import React, { useCallback, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { clusterWidth, graphemes } from '@flowtty/core';
import type { BoxProps, Key, ScrollMetrics } from '@flowtty/core';
import type { Rect } from '@flowtty/core/host';
import { ScrollRevealContext } from '../context/scrollContext.js';
import { Box } from './base/Box.js';
import { Text } from './base/Text.js';
import { useInput } from '../hooks/useInput.js';

export interface ScrollBoxHandle {
  /** Scroll to `offset` rows from the anchored edge (0 = that edge). */
  scrollTo(offset: number): void;
  /** Scroll to the first row. */
  scrollToStart(): void;
  /** Scroll to the last row. With `anchor="bottom"` this also re-pins the view,
   *  so content added later is followed. */
  scrollToEnd(): void;
}

/** The bar's glyphs and brightness. Each glyph is clipped to its first
 *  grapheme and painted only when it fills one narrow cell, otherwise the
 *  default glyph is used. Unset fields take the default look. */
export interface ScrollbarLook {
  thumb?: string;
  track?: string;
  thumbDim?: boolean;
  trackDim?: boolean;
}

const DEFAULT_LOOK: Required<ScrollbarLook> = { thumb: '█', track: '│', thumbDim: true, trackDim: true };

// A glyph the bar can paint: its first cluster, and only when that cluster is
// exactly one cell wide — painting anything else would break the one-column
// geometry the padding column, selection and hit-testing rely on.
function cellGlyph(glyph: string | undefined, fallback: string): string {
  const cluster = glyph === undefined ? undefined : graphemes(glyph)[0];
  return cluster !== undefined && clusterWidth(cluster) === 1 ? cluster : fallback;
}

// A partial look over the defaults: `scrollbar` alone is the default bar.
function resolveLook(spec: boolean | ScrollbarLook): Required<ScrollbarLook> {
  const look = typeof spec === 'object' ? spec : {};
  return {
    thumb: cellGlyph(look.thumb, DEFAULT_LOOK.thumb),
    track: cellGlyph(look.track, DEFAULT_LOOK.track),
    thumbDim: look.thumbDim ?? DEFAULT_LOOK.thumbDim,
    trackDim: look.trackDim ?? DEFAULT_LOOK.trackDim,
  };
}

export interface ScrollBoxProps
  extends Omit<BoxProps, 'scrollTop' | 'scrollBottom' | 'onScrollMetrics' | 'overflow'> {
  children?: ReactNode;
  /** The edge `offset` counts from, and where the view rests. `'bottom'` is the
   *  chat/log shape: the last rows show, and stay in view as content grows —
   *  until the user scrolls up, after which new content no longer moves what
   *  they are reading. Default `'top'`. */
  anchor?: 'top' | 'bottom';
  /** Controlled position: rows from the anchored edge (0 = at that edge). When
   *  set, the box never moves on its own — keys and the wheel only report the
   *  position they ask for through `onScroll`. Omit for an uncontrolled box. */
  offset?: number;
  /** A key or wheel step (or a handle call) asked for a new position. `offset`
   *  is rows from the anchored edge, already clamped. */
  onScroll?: (offset: number, metrics: ScrollMetrics) => void;
  /** Content / viewport heights changed (also fires once after mount). For a
   *  "↑ more" affordance, or a host that clamps its own `offset`. */
  onMetrics?: (metrics: ScrollMetrics) => void;
  /** Handle PgUp / PgDn and the mouse wheel. Default true. Set false when the
   *  host drives `offset` itself, or to park a box that is not the active view. */
  isActive?: boolean;
  /** Rows per wheel notch; a flick's key scrolls that many per notch it carries. Default 3. */
  wheelStep?: number;
  /** Rows per PgUp / PgDn. Default: the viewport height minus one, so one row
   *  of context carries over between pages. */
  pageStep?: number;
  /** Draw a scrollbar in the right-hand column while the content overflows.
   *  `true` (or the bare prop) draws the default bar — a dimmed `█` thumb over
   *  a dimmed `│` track — and `{ thumb, track, thumbDim, trackDim }` changes
   *  the glyphs and each one's brightness. Each glyph is clipped to its first
   *  grapheme and painted only when it fills exactly one cell, otherwise the
   *  default glyph is used. */
  scrollbar?: boolean | ScrollbarLook;
  ref?: Ref<ScrollBoxHandle>;
}

const sameMetrics = (a: ScrollMetrics | null, b: ScrollMetrics): boolean =>
  a !== null && a.contentHeight === b.contentHeight && a.viewportHeight === b.viewportHeight
  && a.scrollTop === b.scrollTop && a.maxScrollTop === b.maxScrollTop;

/**
 * A box that scrolls its children vertically. It sizes like any `<Box>` — give
 * it `flexGrow={1}` and it takes whatever the layout leaves, so the app never
 * adds up sibling heights to know how many rows fit. `position="absolute"`
 * children are overlays: they stay put while the content scrolls (a sticky
 * header row, a "new messages" badge).
 */
export function ScrollBox({
  children, anchor = 'top', offset, onScroll, onMetrics, isActive = true, wheelStep = 3, pageStep,
  scrollbar = false, ref, onLayout, ...boxProps
}: ScrollBoxProps): ReactNode {
  // Uncontrolled position as an absolute scrollTop, or `null` = resting at the
  // anchored edge. Holding an absolute top (not an offset from the bottom) is
  // what keeps a scrolled-up view still while content is appended below it.
  const [top, setTop] = useState<number | null>(null);
  const metricsRef = useRef<ScrollMetrics | null>(null);
  const rectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(null);
  // Mirrored into state only for the scrollbar, which has to re-render on change.
  const [barMetrics, setBarMetrics] = useState<ScrollMetrics | null>(null);

  // Position asked for since the last paint. Several steps can land in one tick
  // (a wheel burst arrives as one stdin chunk) before paint refreshes the
  // metrics; each step builds on the previous one instead of on a stale scrollTop.
  const pendingTopRef = useRef<number | null>(null);
  // The scrollTop the last paint used — what every rect reported by that
  // paint was measured with, whatever has been asked for since.
  const paintedTopRef = useRef(0);

  const controlled = offset !== undefined;
  const fromBottom = anchor === 'bottom';

  // Ask for an absolute scrollTop: report it, and (uncontrolled) move there.
  const goTo = (wantedTop: number) => {
    const m = metricsRef.current;
    const max = m?.maxScrollTop ?? 0;
    const next = Math.max(0, Math.min(max, wantedTop));
    pendingTopRef.current = next;
    if (m) {
      // The metrics the next paint will report, known now: with the scrollbar
      // drawn from them in this same commit, that paint finds nothing changed
      // and queues no second frame for the step.
      const moved = { ...m, scrollTop: next };
      metricsRef.current = moved;
      if (scrollbar) setBarMetrics(moved);
    }
    if (!controlled) setTop(fromBottom ? (next >= max ? null : next) : next);
    if (onScroll && m) onScroll(fromBottom ? max - next : next, { ...m, scrollTop: next });
  };

  // Bring a descendant's rect into view — what the focused component asks
  // for through `useFocus`. The least scroll that shows it whole; its top when
  // it is taller than the viewport. Rects are frame cells, so the viewport's
  // own top is its box top plus border and padding, and a rect is translated
  // with the scrollTop of the paint that measured it — several reveals can
  // land between two paints (Tab held down), each building on the last one
  // asked for. Reads refs only, so the callback is stable and the context
  // never re-renders the children. See docs/input.md (focus + Button).
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  const insetRef = useRef(0);
  insetRef.current = (boxProps.border ? 1 : 0) + (boxProps.paddingTop ?? boxProps.paddingY ?? boxProps.padding ?? 0);
  const reveal = useCallback((rect: Rect) => {
    const m = metricsRef.current;
    const r = rectRef.current;
    if (m === null || r === null) return;
    const row = rect.top - (r.top + insetRef.current) + paintedTopRef.current;
    const from = pendingTopRef.current ?? m.scrollTop;
    let wanted = from;
    if (row + rect.height > from + m.viewportHeight) wanted = row + rect.height - m.viewportHeight;
    if (row < wanted) wanted = row;
    if (wanted !== from) goToRef.current(wanted);
  }, []);

  useImperativeHandle(ref, () => ({
    scrollTo: (o) => goTo(fromBottom ? (metricsRef.current?.maxScrollTop ?? 0) - o : o),
    scrollToStart: () => goTo(0),
    scrollToEnd: () => goTo(Number.MAX_SAFE_INTEGER),
  }));

  useInput((key: Key) => {
    const m = metricsRef.current;
    if (!m) return;
    const from = pendingTopRef.current ?? m.scrollTop;
    const page = pageStep ?? Math.max(1, m.viewportHeight - 1);
    if (key.name === 'pageup') { goTo(from - page); return true; }
    if (key.name === 'pagedown') { goTo(from + page); return true; }
    if (key.name === 'wheelup' || key.name === 'wheeldown') {
      const r = rectRef.current;
      const inside = key.x === undefined || key.y === undefined || r === null
        || (key.x >= r.left && key.x < r.left + r.width && key.y >= r.top && key.y < r.top + r.height);
      if (!inside) return;
      // A flick arrives as one key with the run length, not one per notch.
      goTo(from + (key.name === 'wheelup' ? -wheelStep : wheelStep) * (key.count ?? 1));
      return true; // scrolled: nobody behind the box sees the step
    }
  }, { isActive });

  const scrollProps: Pick<BoxProps, 'scrollTop' | 'scrollBottom'> = controlled
    ? (fromBottom ? { scrollBottom: offset } : { scrollTop: offset })
    : top === null
      ? (fromBottom ? { scrollBottom: 0 } : { scrollTop: 0 })
      : { scrollTop: top };

  const look = scrollbar ? resolveLook(scrollbar) : null;
  const showBar = look !== null && barMetrics !== null && barMetrics.maxScrollTop > 0;
  const basePadRight = boxProps.paddingRight ?? boxProps.paddingX ?? boxProps.padding ?? 0;

  return (
    <Box
      flexDirection="column"
      // The viewport is its own selection scope: a drag inside it is confined
      // to the content rect, which is the rows in view and — because the bar
      // lives in the column `paddingRight` reserves — excludes the scrollbar.
      // See docs/input.md (selection).
      selectionScope
      {...boxProps}
      {...scrollProps}
      paddingRight={showBar ? basePadRight + 1 : boxProps.paddingRight}
      onLayout={(r) => { rectRef.current = r; onLayout?.(r); }}
      onScrollMetrics={(m) => {
        const changed = !sameMetrics(metricsRef.current, m);
        metricsRef.current = m;
        paintedTopRef.current = m.scrollTop;
        pendingTopRef.current = null;
        if (!changed) return;
        onMetrics?.(m);
        if (scrollbar) setBarMetrics(m);
      }}
    >
      <ScrollRevealContext.Provider value={reveal}>{children}</ScrollRevealContext.Provider>
      {look !== null && barMetrics !== null && barMetrics.maxScrollTop > 0
        ? <Scrollbar metrics={barMetrics} look={look} />
        : null}
    </Box>
  );
}

// Thumb length is the viewport's share of the content; its position follows
// scrollTop. An absolute child, so it overlays the viewport instead of scrolling.
function Scrollbar({ metrics, look }: { metrics: ScrollMetrics; look: Required<ScrollbarLook> }) {
  const { viewportHeight: vh, contentHeight, scrollTop, maxScrollTop } = metrics;
  const thumb = Math.max(1, Math.min(vh, Math.round((vh * vh) / contentHeight)));
  const start = maxScrollTop > 0 ? Math.round((scrollTop / maxScrollTop) * (vh - thumb)) : 0;
  return (
    <Box position="absolute" top={0} right={0} width={1} flexDirection="column">
      {Array.from({ length: vh }, (_, i) => (
        i >= start && i < start + thumb
          ? <Text key={i} dim={look.thumbDim}>{look.thumb}</Text>
          : <Text key={i} dim={look.trackDim}>{look.track}</Text>
      ))}
    </Box>
  );
}
