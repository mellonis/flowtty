import React, { useEffect, useState } from 'react';
import { Box, Text, Canvas, Sparkline, Chart } from '@flowtty/react';
import { useTempo } from '../tempo.js';

/**
 * The drawing scene of the showcase: the raw `<Canvas draw>` hook (a sine
 * painted cell by cell, its size read inside `draw`), then the two components
 * built on it — `<Sparkline>` (one line of blocks) and `<Chart>` (axes + a
 * connected braille dot grid) — one step, F9.
 */
export function CanvasScene() {
  const tempo = useTempo();
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPhase((p) => p + 1), tempo(120));
    return () => clearInterval(t);
  }, [tempo]);

  const W = 62;
  // The chart's series: a sine sampled once per phase step, so the braille
  // curve moves on the same clock as the raw plot above it.
  const chartData = Array.from({ length: 40 }, (_, i) => Math.sin(i / 5 + phase / 3));
  const sparkData = Array.from({ length: 24 }, (_, i) => Math.sin(i / 3 + phase / 2));
  return (
    <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={1}>
      <Box flexDirection="column" border="round" borderTitle=" <Canvas draw> " paddingX={1} width={W}>
        <Canvas width={W - 4} height={7} draw={(s) => {
          const yAxis = 4;                       // " 1 │"
          const plotW = s.width - yAxis - 1;
          const mid = Math.floor((s.height - 1) / 2);
          const halfH = Math.max(1, Math.floor(s.height / 2) - 1);

          // The frame: y labels, the axis, a dim zero line, the floor.
          s.text(0, 0, ' 1', { dim: true });
          s.text(0, mid, ' 0', { dim: true });
          s.text(0, s.height - 1, '-1', { dim: true });
          for (let y = 0; y < s.height; y++) s.set(yAxis - 1, y, '│', { dim: true });
          s.fill(yAxis, mid, plotW, 1, '─', { dim: true });
          s.fill(yAxis, s.height - 1, plotW, 1, '─', { dim: true });

          // The curve: one point per plot column, sin(x/5 + phase).
          const color = phase % 8 < 4 ? 'cyan' : 'green';
          for (let x = 0; x < plotW; x++) {
            const v = Math.sin(x / 5 + phase / 3);          // -1..1
            const y = mid - Math.round(v * halfH);
            s.set(yAxis + x, Math.max(0, Math.min(s.height - 1, y)), '•', { color });
          }
          // The moving head: where the curve is at the right edge.
          const vHead = Math.sin((plotW - 1) / 5 + phase / 3);
          const yHead = mid - Math.round(vHead * halfH);
          s.set(yAxis + plotW - 1, Math.max(0, Math.min(s.height - 1, yHead)), '●', { color: 'yellow', bold: true });

          // The plate: the size the hook was handed, drawn inside it.
          const label = `draw() sees ${s.width}×${s.height}`;
          s.text(s.width - label.length - 1, 0, label, { dim: true });
        }} />
      </Box>
      <Box flexDirection="column" border="round" borderTitle=" <Sparkline> " paddingX={1} width={W}>
        <Box flexDirection="row">
          <Text dim>build </Text>
          <Sparkline values={sparkData} min={-1} max={1} color="cyan" />
          <Text dim>  (-1..1)</Text>
        </Box>
      </Box>
      <Box flexDirection="column" border="round" borderTitle=" <Chart> braille " paddingX={1} width={W}>
        <Chart width={W - 4} height={6}
          series={[{ data: chartData, color: phase % 8 < 4 ? 'cyan' : 'green' }]}
          min={-1} max={1}
          yLabel={(v) => v.toFixed(1)}
          xLabels={['t0', 't1']} />
      </Box>
      <Text dim>one step: the raw hook, then Sparkline (blocks) and Chart (axes + connected braille) built on it</Text>
    </Box>
  );
}
