import React, { type ReactNode } from 'react';
import { Text } from './base/Text.js';
import type { Color } from '@flowtty/core';

/** The eight block heights, 1/8 to 8/8 of a cell. */
const BLOCKS = '▁▂▃▄▅▆▇█';

export interface SparklineProps {
  /** The series, in order. One block per value. */
  values: readonly number[];
  /** Cap the width in cells: a longer series is bucketed, the peak of each
   *  bucket kept, so the shape survives. Unset: one cell per value. */
  width?: number;
  /** Scale floor. Unset: the smallest value. A flat series (min === max) sits
   *  mid-height (`▄`). */
  min?: number;
  /** Scale ceiling. Unset: the largest value. Give `min` and `max` to keep two
   *  sparklines on one scale — otherwise each is scaled to itself. */
  max?: number;
  /** Ink of the blocks. Unset: the surrounding ink. */
  color?: Color;
}

/** Bucket a series down to `width` values, each the peak of its bucket. */
function bucketize(values: readonly number[], width: number): number[] {
  if (width >= values.length) return values.slice();
  const out: number[] = [];
  for (let i = 0; i < width; i++) {
    const from = Math.floor((i * values.length) / width);
    const to = Math.max(from + 1, Math.floor(((i + 1) * values.length) / width));
    let peak = -Infinity;
    for (let j = from; j < to && j < values.length; j++) peak = Math.max(peak, values[j]!);
    out.push(peak);
  }
  return out;
}

/**
 * A one-line chart: one block per value, eight heights (`▁▂▃▄▅▆▇█`) — the shape
 * of a series at a glance, in a table cell or a header. No axes and no labels;
 * a `<Chart>` is the one with those. Scaled to its own `min`..`max` unless
 * given, so pass both to keep two on one scale. See docs/components.md
 * (Sparkline).
 */
export function Sparkline({ values, width, min, max, color }: SparklineProps): ReactNode {
  const data = width !== undefined && width > 0 ? bucketize(values, width) : [...values];
  if (data.length === 0) return <Text color={color}>{''}</Text>;
  const lo = min ?? Math.min(...data);
  const hi = max ?? Math.max(...data);
  const span = hi - lo;
  let out = '';
  for (const v of data) {
    // A flat line (span 0) sits in the middle block, not at the floor.
    const level = span === 0 ? 3 : Math.round(((v - lo) / span) * 7);
    out += BLOCKS[Math.max(0, Math.min(7, level))]!;
  }
  return <Text color={color}>{out}</Text>;
}
