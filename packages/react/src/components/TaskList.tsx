import React from 'react';
import type { ReactNode } from 'react';
import { Box } from './base/Box.js';
import { Text } from './base/Text.js';
import { Spinner, type SpinnerType } from './Spinner.js';
import type { Color } from '@flowtty/core';
import { PALETTE } from '../palette.js';

export type TaskState = 'pending' | 'running' | 'success' | 'error' | 'skipped';

export interface TaskItem {
  label: string;
  /** Default 'pending'. */
  state?: TaskState;
  /** Optional status text shown dimmed after the label. */
  detail?: string;
}

export interface TaskListProps {
  tasks: TaskItem[];
  /** Spinner set used for 'running' tasks. Default 'dots'. */
  spinnerType?: SpinnerType;
}

const ICON: Record<Exclude<TaskState, 'running'>, { glyph: string; color?: Color; dim?: boolean }> = {
  pending: { glyph: '◌', dim: true },
  success: { glyph: '✓', color: PALETTE.success },
  error: { glyph: '✗', color: PALETTE.error },
  skipped: { glyph: '↓', color: PALETTE.warning, dim: true },
};

function TaskRow({ task, spinnerType }: { task: TaskItem; spinnerType: SpinnerType }) {
  const state = task.state ?? 'pending';
  return (
    <Box flexDirection="row">
      <Box width={2}>
        {state === 'running'
          ? <Spinner type={spinnerType} />
          : <Text color={ICON[state].color} dim={ICON[state].dim}>{ICON[state].glyph}</Text>}
      </Box>
      <Box flexGrow={1} flexDirection="row">
        <Text dim={state === 'pending'}>{task.label}</Text>
        {task.detail ? <Text dim>{` — ${task.detail}`}</Text> : null}
      </Box>
    </Box>
  );
}

/**
 * A vertical checklist of tasks, each with a state icon: ◌ pending, an animated
 * spinner while running, ✓ success, ✗ error, ↓ skipped. Driven by props — update
 * a task's `state` and re-render to advance it (e.g. as steps of a deploy or
 * build complete).
 */
export function TaskList({ tasks, spinnerType = 'dots' }: TaskListProps): ReactNode {
  return (
    <Box flexDirection="column">
      {tasks.map((t, i) => <TaskRow key={i} task={t} spinnerType={spinnerType} />)}
    </Box>
  );
}
