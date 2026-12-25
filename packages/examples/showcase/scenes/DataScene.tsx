import React, { useState } from 'react';
import { Box, Text, Table, Markdown, useInput } from '@flowtty/react';

interface Pkg { name: string; role: string; size: string; deps: number; notes: string }

const PACKAGES: Pkg[] = [
  { name: 'core', role: 'buffer · layout · paint', size: '17 kB', deps: 1, notes: 'Framework-free. Yoga is the only dependency.' },
  { name: 'react', role: 'reconciler · components', size: '224 kB', deps: 1, notes: 'Bundles `react-reconciler`; React itself is a peer.' },
  { name: 'tty-backend', role: 'alt screen · keys · mouse', size: '8 kB', deps: 1, notes: 'Frame diff: a no-op repaint writes **nothing**.' },
  { name: 'inline-tty-backend', role: 'live region + log', size: '5 kB', deps: 2, notes: 'The `<Static>` pattern: a log above, a live area below.' },
  { name: 'testing', role: 'TestBackend', size: '—', deps: 0, notes: 'Frames as strings, cells with styles, `press` / `paste` / `wheel`.' },
];

export function DataScene() {
  const [row, setRow] = useState(0);
  // Horizontal scroll of the table: ←/→ slide the columns under the pinned
  // `package` column, clamped to the table's own `maxScrollLeft` (reported by
  // onScrollMetrics — the caller owns the position, like `selectedIndex`).
  const [x, setX] = useState(0);
  const [maxX, setMaxX] = useState(0);
  useInput((key) => {
    if (key.name === 'down') setRow((r) => Math.min(PACKAGES.length - 1, r + 1));
    if (key.name === 'up') setRow((r) => Math.max(0, r - 1));
    if (key.name === 'right' || key.name === 'l') setX((v) => Math.min(maxX, v + 2));
    if (key.name === 'left' || key.name === 'h') setX((v) => Math.max(0, v - 2));
  });
  const pkg = PACKAGES[row]!;
  const md = [
    `## @flowtty/${pkg.name}`,
    '',
    pkg.notes,
    '',
    '| field | value |',
    '| :-- | --: |',
    `| role | ${pkg.role} |`,
    `| size | ${pkg.size} |`,
    `| deps | ${pkg.deps} |`,
    '',
    '1. drawn by `<Markdown>`',
    '2. tables, nested lists',
    '   - and a diff:',
    '',
    // Three rows of patch: the added / removed bands, and one context row
    // between them so the bands read as bands.
    '```diff',
    ' <Markdown',
    '-  codeWrap="wrap"',
    '+  lineNumbers',
    '```',
  ].join('\n');
  return (
    <Box flexDirection="row" gap={2} flexGrow={1} flexShrink={1}>
      <Box flexDirection="column" flexShrink={0}>
        <Box flexDirection="row">
          <Text dim>{'<Table> — ↑/↓ row · ←/→ scroll (sticky package) '}</Text>
          <Text color="cyan">{`x=${x}/${maxX}`}</Text>
        </Box>
        <Table
          data={PACKAGES} selectedIndex={row}
          width={66} horizontalScroll stickyFirstColumn scrollLeft={x}
          onScrollMetrics={(m) => setMaxX((prev) => (prev === m.maxScrollLeft ? prev : m.maxScrollLeft))}
          columns={[
            { accessor: 'name', header: 'package' },
            { accessor: 'role', header: 'role' },
            { accessor: 'size', header: 'size', align: 'right' },
            { accessor: 'deps', header: 'deps', align: 'right' },
            { accessor: 'notes', header: 'notes', maxWidth: 30 },
          ]}
        />
      </Box>
      {/* selectionScope: a drag inside the rendered markdown stops at the pane's
          content, so the border and the table beside it never come along. */}
      <Box flexDirection="column" flexGrow={1} flexShrink={1} border="round" borderTitle=" <Markdown> " paddingX={1} selectionScope>
        <Markdown>{md}</Markdown>
      </Box>
    </Box>
  );
}
