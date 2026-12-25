import React, { useEffect, useReducer } from 'react';
import { Box, Text, Canvas, useInput, type Color } from '@flowtty/react';
import { useTempo } from '../tempo.js';
import { H, W, newGame, step, type Dir } from './snake.js';

type Kind = 'empty' | 'body' | 'head' | 'food';
// One board cell is two terminal cells wide: a block for the snake, a dot and
// a space for the empty cell, the diamond and a space for the food.
const LOOK: Record<Kind, { text: string; color?: Color; dim?: boolean }> = {
  empty: { text: '· ', dim: true },
  body: { text: '██', color: 'green' },
  head: { text: '██', color: 'greenBright' },
  food: { text: '◆ ', color: 'redBright' },
};
const ARROWS: Record<string, Dir> = { up: 'up', down: 'down', left: 'left', right: 'right' };

export function SnakeScene() {
  const tempo = useTempo();
  const [game, dispatch] = useReducer(step, undefined, () => newGame());
  useEffect(() => {
    const t = setInterval(() => dispatch({ type: 'tick' }), tempo(85));
    return () => clearInterval(t);
  }, [tempo]);
  useInput((key) => {
    const dir = ARROWS[key.name];
    if (dir) dispatch({ type: 'turn', dir });
    else if (key.name === 'a') dispatch({ type: 'auto' });
  });

  const kind = (x: number, y: number): Kind => {
    if (game.food.x === x && game.food.y === y) return 'food';
    const i = game.snake.findIndex((p) => p.x === x && p.y === y);
    return i === 0 ? 'head' : i > 0 ? 'body' : 'empty';
  };
  return (
    <Box flexDirection="column" flexGrow={1} flexShrink={1} alignItems="center">
      <Box flexDirection="row" gap={3}>
        <Text bold>{`score ${game.score}`}</Text>
        <Text dim>{`length ${game.snake.length}`}</Text>
        <Text dim>{game.auto ? 'the snake is steering itself — an arrow key takes over' : 'you are steering — press a to let it play'}</Text>
      </Box>
      <Box flexDirection="column" border="round" borderTitle=" snake — a ticker, fast input, a frame diff ">
        {/* The board, cell by cell: one write per board cell (2 terminal cells
            each) — no per-row runs, no text nodes to reconcile. */}
        <Canvas width={W * 2} height={H} draw={(s) => {
          for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
              const look = LOOK[kind(x, y)];
              s.text(x * 2, y, look.text, { color: look.color, dim: look.dim });
            }
          }
        }} />
      </Box>
    </Box>
  );
}
