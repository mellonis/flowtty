import React, { type ReactNode } from 'react';
import type { BoxProps, PaintSurface } from '@flowtty/core';
import { Box } from './base/Box.js';

export interface CanvasProps extends Omit<BoxProps, 'onPaint'> {
  /** Children paint AFTER `draw` — a layer over the drawing (a legend, a badge). */
  children?: ReactNode;
  /** Draw the box's content rect cell by cell. Runs on EVERY paint, after the
   *  box's own background, border and text and before its children, with the
   *  rect's size in hand (`surface.width` / `surface.height`) — a chart reads
   *  its size here instead of measuring with `onLayout` and re-rendering. Keep
   *  it cheap: it runs per paint, not per frame change. See docs/components.md
   *  (Canvas) and docs/layout.md (drawing cell by cell). */
  draw: (surface: PaintSurface) => void;
}

/**
 * A box whose content is painted cell by cell by `draw` — the escape hatch for
 * things that are not text: a scatter plot on a braille grid, a heat map, a
 * sparkline. It is `<Box>` plus one paint hook; layout, border, padding, clip
 * and `backgroundColor` are the box's, so a Canvas composes with the rest of
 * the tree like any other box. Drawing into a cell replaces what is under it
 * (the whole point of a layer); use `surface.get` to read it first.
 */
export function Canvas({ draw, children, ...rest }: CanvasProps): ReactNode {
  // Through <Box> on purpose: it is the box that gives `display="none"` and
  // `inert` their scopes (focus and input), and the mouse scope.
  // Children are passed through: they paint AFTER the hook — a layer over the
  // drawing (a legend, a hover badge).
  return <Box {...rest} onPaint={draw}>{children}</Box>;
}
