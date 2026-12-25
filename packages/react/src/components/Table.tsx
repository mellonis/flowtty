import React from 'react';
import { useState, type ReactNode } from 'react';
import { DEFAULT_BORDER_STYLE, GRID_CHARS, fitClusters, graphemes, stringWidth, windowAround, type BorderStyle } from '@flowtty/core';
import { Box } from './base/Box.js';
import { Text } from './base/Text.js';
import { useTerminalSize } from '../hooks/useTerminalSize.js';
import type { Color, Key, ScrollMetrics } from '@flowtty/core';

export type TableAlign = 'left' | 'right' | 'center';

/** Per-cell visual overrides, merged over the row's base style. */
export interface TableCellStyle {
  color?: Color;
  bold?: boolean;
  dim?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
}

export interface TableColumn<T> {
  /** Property key on the row, or a function deriving the cell text. */
  accessor: keyof T | ((row: T, index: number) => string);
  /** Header label. Defaults to `String(accessor)` when the accessor is a key. */
  header?: string;
  /** Horizontal alignment of header + cell content. Default 'left'. */
  align?: TableAlign;
  /** Fixed content width (display columns, excluding padding). Auto-sized to content when omitted. */
  width?: number;
  /** Lower / upper bounds for auto-sizing (cells). */
  minWidth?: number;
  maxWidth?: number;
  /** Per-cell visual overrides (e.g. dim a fallback value). Selection still inverts the row over these. */
  cellStyle?: (row: T, index: number) => TableCellStyle | undefined;
}

export interface TableProps<T> {
  data: readonly T[];
  columns: readonly TableColumn<T>[];
  /** Box-drawing style for the grid, or 'none' for whitespace-separated columns. Default 'round'. */
  border?: BorderStyle | 'none';
  /** Color for the rule glyphs (named / #rrggbb / rgb(...)). */
  borderColor?: Color;
  /** Spaces on each side of cell content. Default 1. */
  cellPadding?: number;
  /** Render the header row. Default true. */
  showHeader?: boolean;
  /** Color for header cells. */
  headerColor?: Color;
  /** Bold header cells. Default true. */
  headerBold?: boolean;
  /**
   * Fixed total width budget (cells). Omit to fit the container: the table
   * measures its allocated width via onLayout and shrinks columns (widest
   * first, with `…` truncation) to fit. Before the first layout it falls back
   * to the terminal width.
   */
  width?: number;
  /**
   * Absolute index into `data` of the highlighted row (the cursor). The row is
   * drawn inverse. Selection state lives in the caller — Table only paints it.
   * Omit for a non-selectable table.
   */
  selectedIndex?: number;
  /**
   * Grow to fill the available height and scroll: only the rows that fit are
   * rendered, windowed around `selectedIndex`, while the header + rules stay
   * pinned (sticky). Columns are still sized from the *full* `data`, so widths
   * don't jitter as rows scroll into view. The caller owns the cursor + key
   * handling and passes `selectedIndex`. Place inside a flex column with height.
   */
  scrollable?: boolean;
  /** When the columns' natural widths exceed the budget, keep those widths and
   *  scroll horizontally instead of shrinking them with `…`. The caller drives
   *  `scrollLeft` (clamped by core to `maxScrollLeft`) and reads the range from
   *  `onScrollMetrics` — like `selectedIndex`, the position is the caller's. */
  horizontalScroll?: boolean;
  /** Columns scrolled off the left edge (controlled; horizontalScroll only). */
  scrollLeft?: number;
  /** Pin the first column at the left edge while the rest slides under it —
   *  needs `horizontalScroll`. The pinned column (its header cell, its body
   *  cells and the rule segments above and below it) is painted a second time,
   *  un-shifted, over the scrolling grid. */
  stickyFirstColumn?: boolean;
  /** Fires every paint with the scroll metrics — the content and viewport
   *  widths, the effective `scrollLeft` and its maximum (with `horizontalScroll`). */
  onScrollMetrics?: (metrics: ScrollMetrics) => void;
  /** A click on a data row, with its index into `data`. The header and the
   *  rules report nothing. */
  onRowClick?: (index: number, key: Key) => void;
}

// Truncate to `width` display columns with a trailing ellipsis, then pad to
// exactly `width` per `align`. A wide cluster that would not fit before the
// ellipsis is dropped, never torn (see docs/terminal.md, display width).
function fitCell(raw: string, width: number, align: TableAlign): string {
  if (width <= 0) return '';
  let body: string;
  if (stringWidth(raw) > width) {
    if (width === 1) body = '…';
    else {
      const clusters = graphemes(raw);
      body = clusters.slice(0, fitClusters(clusters, width - 1)).join('') + '…';
    }
  } else {
    body = raw;
  }
  const deficit = width - stringWidth(body);
  if (deficit <= 0) return body;
  if (align === 'right') return ' '.repeat(deficit) + body;
  if (align === 'center') {
    const left = deficit >> 1;
    return ' '.repeat(left) + body + ' '.repeat(deficit - left);
  }
  return body + ' '.repeat(deficit);
}

function cellTextOf<T>(col: TableColumn<T>, row: T, index: number): string {
  const v = typeof col.accessor === 'function' ? col.accessor(row, index) : row[col.accessor];
  // Cells are single-line; fold newlines so a stray \n can't break row alignment.
  return (v == null ? '' : String(v)).replace(/\n/g, ' ');
}

function headerTextOf<T>(col: TableColumn<T>): string {
  if (col.header !== undefined) return col.header;
  return typeof col.accessor === 'function' ? '' : String(col.accessor);
}

// Distribute a width budget across columns: start at natural content widths,
// then shrink the widest *non-fixed* column by 1 repeatedly until the row fits
// or every shrinkable column is at its floor. Never stretches columns up.
function fitColumns<T>(
  columns: readonly TableColumn<T>[],
  natural: number[],
  contentBudget: number,
): number[] {
  const widths = natural.slice();
  const floor = (i: number): number => Math.max(columns[i]!.minWidth ?? 1, 1);
  const shrinkable = (i: number): boolean => columns[i]!.width === undefined && widths[i]! > floor(i);

  let total = widths.reduce((a, b) => a + b, 0);
  while (total > contentBudget) {
    // Pick the widest shrinkable column.
    let pick = -1;
    for (let i = 0; i < widths.length; i++) {
      if (shrinkable(i) && (pick === -1 || widths[i]! > widths[pick]!)) pick = i;
    }
    if (pick === -1) break; // nothing left to shrink — overflow, clipped by the terminal
    widths[pick]!--;
    total--;
  }
  return widths;
}

/**
 * A declarative data grid. Rows come from `data`; `columns` define how each row
 * maps to a cell (a key or a function), with optional per-column header, align,
 * and width bounds. Drawn with box-drawing rules (`border`) or whitespace
 * (`border="none"`).
 *
 * Fit-to-width: with no `width`, the table measures its container and shrinks
 * the widest columns (truncating cells with `…`) so the grid never exceeds the
 * available width. With `horizontalScroll` the columns keep their natural
 * widths and the grid scrolls instead (`scrollLeft`, `onScrollMetrics`);
 * `stickyFirstColumn` pins column 0 at the left edge over the scrolling grid.
 *
 * Selectable + scrollable: pass `selectedIndex` to inverse-highlight the cursor
 * row, and `scrollable` to grow into the available height and vertically window
 * the rows around the cursor with a sticky header. Cursor state + key handling
 * stay in the caller.
 */
export function Table<T>({
  data, columns,
  border = DEFAULT_BORDER_STYLE, borderColor,
  cellPadding = 1, showHeader = true, headerColor, headerBold = true,
  width, selectedIndex, scrollable = false, onRowClick,
  horizontalScroll = false, scrollLeft, stickyFirstColumn = false, onScrollMetrics,
}: TableProps<T>): ReactNode {
  const term = useTerminalSize();
  const [measured, setMeasured] = useState(0);
  const [measuredH, setMeasuredH] = useState(0);
  const [hoveredRow, setHoveredRow] = useState<number | null>(null);
  const fixed = typeof width === 'number';
  // Budget: explicit prop > measured container > terminal width (pre-layout fallback).
  const budget = fixed ? width : (measured > 0 ? measured : term.width);

  const bordered = border !== 'none';
  const chars = bordered ? GRID_CHARS[border] : null;
  const pad = Math.max(0, cellPadding);
  const ncols = columns.length;

  // Natural content width per column (display columns), honoring explicit width / bounds.
  const natural = columns.map((col, c) => {
    if (typeof col.width === 'number') return Math.max(0, col.width);
    let w = stringWidth(headerTextOf(col));
    for (let i = 0; i < data.length; i++) w = Math.max(w, stringWidth(cellTextOf(col, data[i]!, i)));
    if (col.minWidth !== undefined) w = Math.max(w, col.minWidth);
    if (col.maxWidth !== undefined) w = Math.min(w, col.maxWidth);
    return Math.max(0, w);
  });

  // Chrome that doesn't shrink: verticals + per-cell padding.
  const verticals = bordered ? ncols + 1 : 0;
  const fixedChrome = verticals + ncols * 2 * pad;
  const contentBudget = Math.max(ncols, budget - fixedChrome);
  // With horizontalScroll the columns keep their natural widths and the grid
  // scrolls; without it they shrink to fit the budget, truncating with `…`.
  const colWidths = horizontalScroll ? natural.slice() : fitColumns(columns, natural, contentBudget);
  // Paddings live in the cell text; the rule segment width per column = content + 2*pad.
  const segWidths = colWidths.map((w) => w + 2 * pad);
  // The full grid width: what a row box is given explicitly so Yoga reports a
  // content width wider than the viewport (the scroll range comes from that).
  const rowWidth = segWidths.reduce((a, b) => a + b, 0) + (bordered ? ncols + 1 : 0);
  const pinFirst = stickyFirstColumn && horizontalScroll && ncols > 0;

  // Highlighted row, clamped into range (-1 = no selection).
  const selIdx = selectedIndex == null ? -1 : Math.max(0, Math.min(data.length - 1, selectedIndex));

  // Scrolling: render only the rows that fit the measured viewport, windowed
  // around the cursor. Header + rules stay pinned because they're emitted every
  // frame regardless of the window. Chrome = top/bottom rules + (header row +
  // its mid rule). Pre-measure, fall back to the terminal height (clipped by
  // overflow:hidden) so the first frame isn't a one-row flash.
  const chromeLines = (bordered ? 2 : 0) + (showHeader ? (bordered ? 2 : 1) : 0);
  const viewportH = measuredH > 0 ? measuredH : term.height;
  const capacity = Math.max(1, viewportH - chromeLines);
  let renderStart = 0;
  let rows: readonly T[] = data;
  if (scrollable && data.length > 0) {
    const w = windowAround(data, selIdx < 0 ? 0 : selIdx, capacity);
    renderStart = w.start;
    rows = w.items;
  }

  const rule = (kind: 'top' | 'mid' | 'bottom'): string => {
    const c = chars!;
    const left = kind === 'top' ? c.tl : kind === 'bottom' ? c.bl : c.tRight;
    const mid = kind === 'top' ? c.tDown : kind === 'bottom' ? c.tUp : c.cross;
    const right = kind === 'top' ? c.tr : kind === 'bottom' ? c.br : c.tLeft;
    return left + segWidths.map((w) => c.h.repeat(w)).join(mid) + right;
  };
  // A rule line at an explicit width when horizontally scrolling: a column box
  // would otherwise stretch the rule's row to the viewport and hide the overflow.
  const ruleLine = (kind: 'top' | 'mid' | 'bottom'): ReactNode => (
    horizontalScroll
      ? <Box width={rowWidth} flexShrink={0}><Text color={borderColor}>{rule(kind)}</Text></Box>
      : <Text color={borderColor}>{rule(kind)}</Text>
  );

  const padStr = ' '.repeat(pad);
  // `selected` inverts the row's cells and the verticals BETWEEN them, so the
  // highlight reads as one continuous bar. The two outer borders stay plain: an
  // inverse `│` fills its whole cell, and the bar would poke half a cell past
  // the table's frame on each side. Per-cell
  // styles layer underneath: their dim/color/underline/strikethrough still
  // apply, but the row's inverse + bold take precedence so the cursor stays
  // legible over any column accent.
  // Under the pointer a row's cells are underlined, over the selected row's
  // bar too. One hovered index for the table, set through the row's
  // `onHoverChange`: the rows are closures of this render, not components, and
  // a cursor move already re-renders them all. Only rows with `onRowClick`
  // take part. See docs/components.md (Table).
  const renderRow = (
    cells: string[], header: boolean, selected = false,
    styles?: (TableCellStyle | undefined)[],
    onClick?: (key: Key) => void,
    index?: number,
  ) => {
    const spans: React.ReactNode[] = [];
    const hovered = index !== undefined && index === hoveredRow;
    if (bordered) spans.push(<Text key="l" color={borderColor}>{chars!.v}</Text>);
    for (let c = 0; c < ncols; c++) {
      const content = padStr + fitCell(cells[c] ?? '', colWidths[c]!, columns[c]!.align ?? 'left') + padStr;
      const st = styles?.[c];
      spans.push(
        header
          ? <Text key={`c${c}`} bold={headerBold} color={headerColor}>{content}</Text>
          : <Text
              key={`c${c}`}
              bold={selected || st?.bold}
              inverse={selected}
              underline={hovered || st?.underline}
              dim={st?.dim}
              color={selected ? undefined : st?.color}
              strikethrough={st?.strikethrough}
            >{content}</Text>,
      );
      if (bordered) spans.push(<Text key={`v${c}`} color={borderColor} inverse={selected && c < ncols - 1}>{chars!.v}</Text>);
    }
    // `onClick` / `onHoverChange` are only ever spread IN when a handler was
    // given — never present with value `undefined` — so a table with no
    // `onRowClick` puts no row (and no header row) through `MouseScope`: no
    // passive input subscription, no `mouseScope` prop, per row. See
    // docs/input.md (clicks and hover).
    const mouse = onClick === undefined ? {} : {
      onClick,
      onHoverChange: (on: boolean) => setHoveredRow((prev) => (on ? index! : prev === index ? null : prev)),
    };
    return <Box flexDirection="row" width={horizontalScroll ? rowWidth : undefined} flexShrink={horizontalScroll ? 0 : undefined} {...mouse}>{spans}</Box>;
  };

  // The pinned first column: the same cell renderer, cut to column 0 — its
  // outer vertical, its cell, and the vertical that closes it.
  const pinW = (bordered ? 1 : 0) + (segWidths[0] ?? 0) + (bordered ? 1 : 0);
  const renderPinRow = (
    cells: string[], header: boolean, selected = false,
    styles?: (TableCellStyle | undefined)[],
    onClick?: (key: Key) => void,
    index?: number,
  ): ReactNode => {
    const hovered = index !== undefined && index === hoveredRow;
    const content = padStr + fitCell(cells[0] ?? '', colWidths[0]!, columns[0]!.align ?? 'left') + padStr;
    const st = styles?.[0];
    const spans: React.ReactNode[] = [];
    if (bordered) spans.push(<Text key="l" color={borderColor}>{chars!.v}</Text>);
    spans.push(
      header
        ? <Text key="c0" bold={headerBold} color={headerColor}>{content}</Text>
        : <Text
            key="c0"
            bold={selected || st?.bold}
            inverse={selected}
            underline={hovered || st?.underline}
            dim={st?.dim}
            color={selected ? undefined : st?.color}
            strikethrough={st?.strikethrough}
          >{content}</Text>,
    );
    if (bordered) spans.push(<Text key="v0" color={borderColor} inverse={selected && ncols > 1}>{chars!.v}</Text>);
    const mouse = onClick === undefined ? {} : {
      onClick,
      onHoverChange: (on: boolean) => setHoveredRow((prev) => (on ? index! : prev === index ? null : prev)),
    };
    return <Box flexDirection="row" {...mouse}>{spans}</Box>;
  };

  const headerCells = columns.map((col) => headerTextOf(col));
  const grid = (
    <>
      {bordered && ruleLine('top')}
      {showHeader && renderRow(headerCells, true)}
      {showHeader && bordered && ruleLine('mid')}
      {rows.map((row, i) => {
        const abs = renderStart + i;
        const cells = columns.map((col) => cellTextOf(col, row, abs));
        const styles = columns.map((col) => col.cellStyle?.(row, abs));
        return (
          <React.Fragment key={abs}>
            {renderRow(cells, false, abs === selIdx, styles, onRowClick === undefined ? undefined : (k) => onRowClick(abs, k), abs)}
          </React.Fragment>
        );
      })}
      {bordered && ruleLine('bottom')}
    </>
  );

  // Measure the allocated width (when not fixed) and — for a scrollable table —
  // the allocated height. The outer column box stretches to the parent's
  // cross-axis by default (Yoga alignItems: stretch), so onLayout reports the
  // available width; `flexGrow` makes it claim the available height to scroll
  // within. `flexShrink` is the load-bearing half: Yoga defaults it to 0, so
  // without it the box refuses to shrink below its content and — because the
  // first frame renders at the term-height fallback — it would self-stabilize
  // at the full screen height (over-tall, clipping its own bottom border). With
  // flexShrink it collapses to its flex allocation and the row window fits.
  // Diff before setState — onLayout fires on every paint.
  const measureWidth = !fixed;
  const measure = measureWidth || scrollable;
  return (
    <Box
      flexDirection="column"
      overflow="hidden"
      // A grid reads as one thing: a drag that starts in it is confined to it,
      // so sweeping a column never runs into whatever sits beside the table.
      // The rules and the padding are painted text and come along, as they do
      // in the terminal's own selection (docs/input.md — selection).
      selectionScope
      flexGrow={scrollable ? 1 : undefined}
      flexShrink={scrollable ? 1 : undefined}
      onLayout={measure || horizontalScroll ? (r) => {
        if (measureWidth && r.width !== measured) setMeasured(r.width);
        if (scrollable && r.height !== measuredH) setMeasuredH(r.height);
      } : undefined}
      // With an explicit `width` the box must hold that budget: in a
      // content-sized column (no flex parent constraining it) an unpinned box
      // would grow to the rows' natural width and never overflow. Without a
      // `width` the box sizes to its container, as any Box does — a container
      // narrower than the rows is what makes them scroll.
      width={horizontalScroll && fixed ? budget : undefined}
      {...(horizontalScroll ? { scrollLeft: scrollLeft ?? 0, onScrollMetrics } : {})}
    >
      {grid}
      {pinFirst ? (
        // The pinned column: painted a second time, un-shifted, over the
        // scrolling grid. An absolute overlay (the viewport is its containing
        // block), so core neither scrolls it horizontally nor counts it in the
        // content width — the scroll range stays the full grid's.
        <Box position="absolute" top={0} left={0} width={pinW} flexDirection="column">
          {bordered && <Text color={borderColor}>{rule('top').slice(0, pinW)}</Text>}
          {showHeader && renderPinRow(headerCells, true)}
          {showHeader && bordered && <Text color={borderColor}>{rule('mid').slice(0, pinW)}</Text>}
          {rows.map((row, i) => {
            const abs = renderStart + i;
            const cells = columns.map((col) => cellTextOf(col, row, abs));
            const styles = columns.map((col) => col.cellStyle?.(row, abs));
            return (
              <React.Fragment key={abs}>
                {renderPinRow(cells, false, abs === selIdx, styles, onRowClick === undefined ? undefined : (k) => onRowClick(abs, k), abs)}
              </React.Fragment>
            );
          })}
          {bordered && <Text color={borderColor}>{rule('bottom').slice(0, pinW)}</Text>}
        </Box>
      ) : null}
    </Box>
  );
}

