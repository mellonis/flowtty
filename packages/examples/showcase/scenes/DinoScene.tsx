import React, { useEffect, useReducer } from 'react';
import { Box, Text, Canvas, useInput } from '@flowtty/react';
import { useTempo } from '../tempo.js';
import { H, W, DINO_X, DINO_W, DINO_H, CACTUS_W, newGame, step } from './dino.js';

// The T-rex, as blocks, two frames of the run: legs switch, the body stays.
const DINO_A = [
  ' ███',
  '████',
  '████',
  '█ ██',
];
const DINO_B = [
  ' ███',
  '████',
  '████',
  '██ █',
];

// Exactly `h` rows — the collision box in dino.ts counts the cactus as h rows
// tall above the ground, so a sprite one row taller than h would let the dino
// stand on its top row and survive.
function CactusSprite({ h }: { h: number }): string[] {
  const full = [' █', '██', '█ ', '██'];
  return h >= 4 ? full : full.slice(4 - h);
}

/**
 * Chrome's T-rex runner, on `<Canvas draw>`: the same game as the snake scene
 * but painted cell by cell — a sprite at a float position, a ground line, a
 * score readout, and the autopilot jumping (space/↑ takes over, a jumps back).
 */
export function DinoScene() {
  const tempo = useTempo();
  const [game, dispatch] = useReducer(step, undefined, () => newGame());
  useEffect(() => {
    const t = setInterval(() => dispatch({ type: 'tick' }), tempo(55));
    return () => clearInterval(t);
  }, [tempo]);
  useInput((key) => {
    if (key.name === ' ' || key.name === 'up' || key.name === 'w' || key.name === 'k') dispatch({ type: 'jump' });
    else if (key.name === 'r') dispatch({ type: 'restart' });
    else if (key.name === 'a') dispatch({ type: 'auto' });
  });

  const scoreText = `HI ${String(game.best).padStart(5, '0')}  ${String(game.score).padStart(5, '0')}`;
  return (
    <Box flexDirection="column" flexGrow={1} flexShrink={1} alignItems="center" gap={1}>
      <Box flexDirection="row" gap={3}>
        <Text bold>{`score ${game.score}`}</Text>
        <Text dim>{game.auto ? 'the dino is jumping on its own — space takes over' : 'you have the controls — press a to let it play'}</Text>
        <Text dim>space/↑ jump · r restart</Text>
      </Box>
      <Canvas width={W} height={H} draw={(s) => {
        const ground = s.height - 1;
        const feet = (y: number): number => ground - 1 - Math.round(y);

        // Ground: one dim rule across the canvas.
        for (let x = 0; x < s.width; x++) s.set(x, ground, '─', { dim: true });

        // Cacti, bottom-aligned to the ground.
        for (const c of game.cacti) {
          const gx = Math.round(c.x);
          const rows = CactusSprite(c.h);
          for (let i = 0; i < rows.length; i++) {
            const y = feet(0) - (rows.length - 1 - i);
            const row = rows[i]!;
            for (let j = 0; j < CACTUS_W; j++) {
              const ch = row[j];
              if (ch && ch !== ' ') s.set(gx + j, y, ch, { color: 'green' });
            }
          }
        }

        // The dino: in the air at round(y), legs alternate while on the ground.
        const sprite = game.onGround && game.frame % 2 === 0 ? DINO_A : DINO_B;
        const top = feet(game.y) - (DINO_H - 1);
        for (let i = 0; i < DINO_H && i < sprite.length; i++) {
          const row = sprite[i]!;
          for (let j = 0; j < DINO_W && j < row.length; j++) {
            if (row[j] !== ' ') s.set(DINO_X + j, top + i, row[j]!, { color: game.over ? 'red' : 'cyan', bold: true });
          }
        }

        // The score, top-right.
        s.text(s.width - scoreText.length, 0, scoreText, { dim: true });

        if (game.over) {
          const msg = ' G A M E   O V E R ';
          s.text(Math.floor((s.width - msg.length) / 2), Math.floor(s.height / 2) - 1, msg, { color: 'red', bold: true });
          const hint = 'space to retry';
          s.text(Math.floor((s.width - hint.length) / 2), Math.floor(s.height / 2) + 1, hint, { dim: true });
        }
      }} />
      <Text dim>{`${game.auto ? 'autopilot' : 'manual'} · jumps ${game.jumps} · speed ${game.speed.toFixed(1)} · best ${game.best}`}</Text>
    </Box>
  );
}
