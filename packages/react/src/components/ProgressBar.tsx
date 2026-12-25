import React from 'react';
import { useState, type ReactNode } from 'react';
import { Box } from './base/Box.js';
import { Text } from './base/Text.js';
import type { Color, TextStyle } from '@flowtty/core';

/** The parts a ProgressBar is drawn from — what `styles` names. */
export type ProgressBarRole = 'filled' | 'empty' | 'percent';

/** One role's style: a whole TextStyle, or just a colour. */
export type ProgressBarStyle = TextStyle | Color;

/** Per-role styles; a role left out keeps its default. */
export type ProgressBarStyles = Partial<Record<ProgressBarRole, ProgressBarStyle>>;

export interface ProgressBarProps {
  /** Current progress. Treated as a 0..1 fraction unless `total` is given. */
  value: number;
  /** When set, the fraction is `value / total` (clamped to 0..1). */
  total?: number;
  /** Fixed bar width in cells. Omit to fill the row (measured via onLayout). */
  width?: number;
  /** Glyph for filled cells. Default '█'. */
  char?: string;
  /** Glyph for empty cells. Default '░'. */
  emptyChar?: string;
  /** Append a ` NN%` readout after the bar. Default false. */
  showPercent?: boolean;
  /** Per-part styles: `filled`, `empty`, `percent` (the appended readout) — each
   *  a TextStyle or a bare colour. A role left out keeps its default (the empty
   *  cells are dim; the rest take the surrounding ink). */
  styles?: ProgressBarStyles;
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** A role's style over the base: `s` a TextStyle or a bare colour (≡ its
 *  `color`); a field left undefined in `s` keeps the base's. */
function mergeStyle(base: TextStyle, s: ProgressBarStyle | undefined): TextStyle {
  const own: TextStyle = typeof s === 'string' ? { color: s } : s ?? {};
  return {
    color: own.color ?? base.color,
    backgroundColor: own.backgroundColor ?? base.backgroundColor,
    bold: own.bold ?? base.bold,
    dim: own.dim ?? base.dim,
    underline: own.underline ?? base.underline,
    inverse: own.inverse ?? base.inverse,
    strikethrough: own.strikethrough ?? base.strikethrough,
    link: own.link ?? base.link,
  };
}

/**
 * A determinate progress bar. Progress is driven by props — re-render with a new
 * `value` to advance it (it does not animate on its own). With no `width` it
 * fills the available row; the percent readout, when shown, takes its own space
 * so the bar measures the remainder.
 */
export function ProgressBar({
  value, total, width, char = '█', emptyChar = '░', showPercent = false, styles,
}: ProgressBarProps): ReactNode {
  const fraction = clamp01(total !== undefined ? (total <= 0 ? 0 : value / total) : value);
  const [measured, setMeasured] = useState(0);
  const fixed = typeof width === 'number';
  const barW = Math.max(0, fixed ? width : measured);

  const filledStyle = mergeStyle({}, styles?.filled);
  const emptyStyle = mergeStyle({ dim: true }, styles?.empty);
  const percentStyle = mergeStyle({}, styles?.percent);

  const filled = Math.round(fraction * barW);
  const inner = (
    <>
      {/* Both runs stay mounted even when empty: a <Text> holds its row open,
          which keeps a fill-mode bar one row tall on the pre-measure frame. */}
      <Text {...filledStyle}>{char.repeat(filled)}</Text>
      <Text {...emptyStyle}>{emptyChar.repeat(Math.max(0, barW - filled))}</Text>
    </>
  );
  const percent = showPercent
    ? <Text {...percentStyle}>{` ${Math.round(fraction * 100)}%`}</Text>
    : null;

  if (fixed) {
    return (
      <Box flexDirection="row">
        <Box flexDirection="row" width={barW}>{inner}</Box>
        {percent}
      </Box>
    );
  }
  return (
    <Box flexDirection="row">
      <Box
        flexDirection="row"
        flexGrow={1}
        overflow="hidden"
        onLayout={(r) => { if (r.width !== measured) setMeasured(r.width); }}
      >
        {inner}
      </Box>
      {percent}
    </Box>
  );
}
