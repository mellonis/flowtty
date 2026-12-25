import React, { useEffect, useState } from 'react';
import { Box, Text, Canvas } from '@flowtty/react';
import { useTempo } from '../tempo.js';

/**
 * `<Canvas draw>` in the showcase: a sine curve painted cell by cell into the
 * box's content rect — axes, gridline and a moving point. The plot reads its
 * size inside `draw` (`s.width` / `s.height`), so there is no onLayout round
 * trip: the same draw call works at any size.
 */
export function CanvasScene() {
  const tempo = useTempo();
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPhase((p) => p + 1), tempo(120));
    return () => clearInterval(t);
  }, [tempo]);

  const W = 62, H = 14;
  return (
    <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={1}>
      <Box flexDirection="column" border="round" borderTitle=" <Canvas draw> " paddingX={1} width={W}>
        <Canvas width={W - 4} height={H - 2} draw={(s) => {
          const yAxis = 4;                       // " 1.0 │"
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
      <Text dim>cell by cell: axes, gridline, sine · the size is in hand inside draw() — no onLayout, no second frame</Text>
    </Box>
  );
}
