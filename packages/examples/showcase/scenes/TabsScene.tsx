import React, { useState } from 'react';
import { Box, Text, Tabs, TextInput, FocusGroup } from '@flowtty/react';

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'config', label: 'Config' },
  { value: 'logs', label: 'Logs' },
];

export function TabsScene() {
  const [tab, setTab] = useState('overview');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  return (
    <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={1}>
      <Box flexDirection="column" border="round" borderTitle=" <Tabs> " paddingX={1} width={62}>
        <FocusGroup>
          <Tabs tabs={TABS} value={tab} onChange={setTab}>
            <Box key="overview" flexDirection="column">
              <Text>Overview — ←/→ move, Home/End jump, a click picks</Text>
              <Text dim>a hidden panel is display="none": mounted, not focusable</Text>
            </Box>
            <Box key="config" flexDirection="column">
              <Text>Config — type a name, switch tabs, come back</Text>
              <TextInput value={name} onChange={setName} placeholder="your name" />
              <Text dim>{`value: ${JSON.stringify(name)}`}</Text>
            </Box>
            <Box key="logs" flexDirection="column">
              <Text>Logs — a second field, its own state</Text>
              <TextInput value={note} onChange={setNote} placeholder="a note" />
            </Box>
          </Tabs>
          <Text>{''}</Text>
          <Text dim>{`active: ${tab}`}</Text>
        </FocusGroup>
      </Box>
    </Box>
  );
}
