// The ProgressBar demo's screen; index.tsx mounts it on a TtyBackend.
//
// Every row is one prop configuration: the bar, and under it the props that
// drew it. Styling goes through `styles` — one map, three roles: filled,
// empty, percent.
import React from 'react';
import { Box, Text, ProgressBar, HelpBar, useApp, useInput, useTicker } from '@flowtty/react';

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box flexDirection="column" border="round" borderTitle={` ${title} `} paddingX={1} width={80}>
      {children}
    </Box>
  );
}

function Row({ code, children }: { code: string; children: React.ReactNode }) {
  return (
    <Box flexDirection="column">
      {children}
      <Text dim>{code}</Text>
    </Box>
  );
}

export interface ProgressBarDemoProps {
  /** 0..1 — the fraction every animated bar shows. */
  value: number;
}

export function ProgressBarDemo({ value }: ProgressBarDemoProps): React.ReactNode {
  return (
    <Box flexDirection="column" gap={1}>
      <Panel title="styles">
        <Row code="value width={30}   // no styles: plain bar">
          <ProgressBar value={value} width={30} />
        </Row>
        <Row code="styles={{ filled: 'cyan' }}">
          <ProgressBar value={value} width={30} styles={{ filled: 'cyan' }} />
        </Row>
        <Row code="styles={{ filled: 'cyan', empty: { color: '#444444', dim: true } }}">
          <ProgressBar value={value} width={30} styles={{ filled: 'cyan', empty: { color: '#444444', dim: true } }} />
        </Row>
        <Row code="styles={{ filled: { bold: true, color: 'green' }, empty: 'gray' }}">
          <ProgressBar value={value} width={30} styles={{ filled: { color: 'green', bold: true }, empty: 'gray' }} />
        </Row>
      </Panel>

      <Panel title="showPercent · fill mode">
        <Row code="showPercent styles={{ percent: {color:'white',backgroundColor:'blue'} }}">
          <ProgressBar value={value} width={30} showPercent styles={{ percent: {color:'white',backgroundColor:'blue'} }} />
        </Row>
        <Row code="no width → fills the row; the readout reserves its own space">
          <ProgressBar value={value} showPercent styles={{ filled: 'cyan' }} />
        </Row>
      </Panel>
    </Box>
  );
}

export function App(): React.ReactNode {
  const { exit } = useApp();
  const tick = useTicker({ interval: 300 });
  useInput((key) => { if (key.name === 'q') exit(); });
  const value = ((tick + 50) % 101) / 100;
  return (
    <Box flexDirection="column" flexGrow={1}>
      <Box flexDirection="column" flexGrow={1} gap={1}>
        <ProgressBarDemo value={value} />
      </Box>
      <HelpBar>q quit · the value starts at 50% and loops up through 100% and back</HelpBar>
    </Box>
  );
}
