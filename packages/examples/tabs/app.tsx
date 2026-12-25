// The Tabs demo's screen; index.tsx mounts it on a TtyBackend.
//
// One <Tabs> in the ratatui look: │ a │ b │ c │ with the active tab inverse and
// bold, and the panels below it keyed by tab value. The Config panel holds a
// text field: type in it, switch tabs, come back — the text is still there,
// because the hidden panel is display="none", not unmounted.
import React, { useState } from 'react';
import { Box, Text, Tabs, TextInput, HelpBar, FocusGroup, useApp, useInput } from '@flowtty/react';

export const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'config', label: 'Config' },
  { value: 'logs', label: 'Logs' },
];

export interface TabsDemoProps {
  /** Tab shown first. Default 'overview'. */
  initial?: string;
}

export function TabsDemo({ initial = 'overview' }: TabsDemoProps): React.ReactNode {
  const [tab, setTab] = useState(initial);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  return (
    <FocusGroup>
      <Box flexDirection="column" width={60} border="round" borderTitle=" Tabs " paddingX={1}>
        <Tabs tabs={TABS} value={tab} onChange={setTab}>
          <Box key="overview" flexDirection="column">
            <Text>Overview panel — nothing to edit here.</Text>
            <Text dim>←/→ (or h/l) move, Home/End jump, a click picks a tab.</Text>
          </Box>
          <Box key="config" flexDirection="column">
            <Text>Config panel — type your name, switch tabs, come back:</Text>
            <TextInput value={name} onChange={setName} placeholder="your name" />
            <Text dim>{`value: ${JSON.stringify(name)}`}</Text>
          </Box>
          <Box key="logs" flexDirection="column">
            <Text>Logs panel — a second field, its own state.</Text>
            <TextInput value={note} onChange={setNote} placeholder="a note" />
            <Text dim>{`value: ${JSON.stringify(note)}`}</Text>
          </Box>
        </Tabs>
        <Text dim>{`active: ${tab} · the hidden panels keep their state`}</Text>
      </Box>
    </FocusGroup>
  );
}

export function App(): React.ReactNode {
  const { exit } = useApp();
  useInput((key) => { if (key.name === 'q') exit(); });
  return (
    <Box flexDirection="column" flexGrow={1}>
      <Box flexDirection="column" flexGrow={1}>
        <TabsDemo />
      </Box>
      <HelpBar>q quit · Tab moves between the bar and the field in the shown panel</HelpBar>
    </Box>
  );
}
