import React, { type ReactNode } from 'react';
import { Canvas } from './Canvas.js';
import { brailleGrid, type BoxProps, type Color } from '@flowtty/core';

export interface ChartSeries {
  /** The data, in order. One sample per x step. */
  data: readonly number[];
  /** Ink of this series' dots. Default 'cyan'. Only the first series is drawn
   *  with colour of its own — one cell has one foreground, so two series in
   *  the same cell share it. */
  color?: Color;
}

export interface ChartProps extends Omit<BoxProps, 'onPaint' | 'children' | 'draw'> {
  /** The series to plot. The first one is drawn; keep to one while braille's
   *  one-colour-per-cell rule bites (docs/components.md — Chart). */
  series: readonly ChartSeries[];
  /** Scale floor (y). Unset: the smallest value. Give `min`/`max` to fix the
   *  domain — e.g. 0..100 for a percentage. */
  min?: number;
  /** Scale ceiling (y). Unset: the largest value. */
  max?: number;
  /** Format a y tick label (drawn at the left of the axis, 4 cells wide).
   *  Unset: no y labels and no y axis — the plot fills the whole box. */
  yLabel?: (value: number) => string;
  /** Draw x labels under the plot (from `xLabels`). Unset: no x row. */
  xLabels?: readonly string[];
  /** Use a braille dot grid (2×4 dots per cell, 8× resolution) instead of one
   *  dot per cell. Default true. */
  braille?: boolean;
  /** Ink of the axes, gridline and labels. Default: dim. */
  axisColor?: Color;
}

/** The y-axis gutter width when `yLabel` is given: " 100│" — 4 cells + the bar. */
const Y_AXIS = 5;

/**
 * A line chart on `<Canvas draw>`: axes, tick labels and the plot, sized from
 * the content rect inside `draw` (no `onLayout` round trip). By default the
 * plot is a braille dot grid — 2×4 dots per cell — and consecutive samples are
 * connected, so a slope leaves no gap. One series is plotted; with two, the
 * first one's colour wins in a shared cell. See docs/components.md (Chart).
 */
export function Chart({
  series, min, max, yLabel, xLabels, braille = true, axisColor,
  ...box
}: ChartProps): ReactNode {
  return (
    <Canvas
      {...box}
      draw={(s) => {
        const values = series[0]?.data ?? [];
        const color = series[0]?.color ?? 'cyan';
        const hasY = yLabel !== undefined;
        const hasX = xLabels !== undefined && xLabels.length > 0;
        const axisX = hasY ? Math.min(Y_AXIS - 1, s.width - 1) : 0;   // column of the '│'
        const plotX = hasY ? axisX + 1 : 0;
        const plotW = Math.max(0, s.width - plotX);
        const plotH = Math.max(1, s.height - (hasX ? 1 : 0));
        if (plotW === 0 || values.length === 0) return;

        const lo = min ?? Math.min(...values);
        const hi = max ?? Math.max(...values);
        const span = hi - lo || 1;
        // Series x positions: evenly across the plot, at the cell (or dot)
        // column centres. Braille: 2 cols x 4 rows per cell.
        const dotsX = braille ? plotW * 2 : plotW;
        const dotsY = braille ? plotH * 4 : plotH;
        const yOf = (v: number): number =>
          Math.max(0, Math.min(dotsY - 1, Math.round((1 - (v - lo) / span) * (dotsY - 1))));
        const xOf = (i: number): number =>
          values.length === 1 ? Math.floor((dotsX - 1) / 2) : Math.round((i / (values.length - 1)) * (dotsX - 1));

        const grid = braille ? brailleGrid(plotW, plotH) : null;
        const axisStyle = axisColor === undefined ? { dim: true } : { color: axisColor };
        if (grid) {
          let prev: [number, number] | null = null;
          for (let i = 0; i < values.length; i++) {
            const p: [number, number] = [xOf(i), yOf(values[i]!)];
            if (prev) grid.line(prev[0], prev[1], p[0], p[1]);
            else grid.dot(p[0], p[1]);
            prev = p;
          }
          // Axes: the y bar and the x row, then the glyphs.
          if (hasY) for (let y = 0; y < plotH; y++) s.set(axisX, y, '│', axisStyle);
          for (const c of grid.filled()) s.set(plotX + c.x, c.y, c.char, { color });
        } else {
          // Plain cells: one dot per cell column, connected by filling the rows
          // between two samples.
          let prev: [number, number] | null = null;
          for (let i = 0; i < values.length; i++) {
            const p: [number, number] = [xOf(i), yOf(values[i]!)];
            if (prev) {
              const [x0, y0] = prev; const [x1, y1] = p;
              const xLo = Math.min(x0, x1), xHi = Math.max(x0, x1);
              for (let x = xLo; x <= xHi; x++) {
                const t = xHi === xLo ? 0 : (x - x0) / (x1 - x0);
                s.set(x, Math.max(0, Math.min(plotH - 1, Math.round(y0 + (y1 - y0) * t))), '•', { color });
              }
            } else {
              s.set(p[0], p[1], '•', { color });
            }
            prev = p;
          }
          if (hasY) for (let y = 0; y < plotH; y++) s.set(axisX, y, '│', axisStyle);
        }

        if (hasY) {
          const labelOf = (v: number, row: number): void => {
            const text = yLabel!(v).slice(0, axisX);
            s.text(Math.max(0, axisX - text.length), row, text, axisStyle);
          };
          labelOf(hi, 0);
          if (plotH > 2) labelOf(lo, plotH - 1);
        }
        if (hasX) {
          const row = plotH;
          if (hasY) {
            s.set(axisX, row, '└', axisStyle);
            s.fill(plotX, row, plotW, 1, '─', axisStyle);
          }
          // Labels spaced across the plot's width (clipped to it).
          const labels = xLabels!;
          for (let i = 0; i < labels.length; i++) {
            const at = plotX + (labels.length === 1 ? 0 : Math.round((i / (labels.length - 1)) * Math.max(0, plotW - labels[i]!.length)));
            s.text(Math.min(at, plotX + plotW - labels[i]!.length), row, labels[i]!, axisStyle);
          }
        }
      }}
    />
  );
}
