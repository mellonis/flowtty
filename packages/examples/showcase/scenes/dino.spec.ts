import { describe, test, expect } from 'vitest';
import { newGame, step, type Game } from './dino.js';

const run = (g: Game, ticks: number): Game => { for (let i = 0; i < ticks; i++) g = step(g, { type: 'tick' }); return g; };

describe('dino', () => {
  test('the autopilot survives a long run, scoring — and the run is the same every time', () => {
    const a = run(newGame(), 1500);
    const b = run(newGame(), 1500);
    expect(a.over).toBe(false);
    expect(a.score).toBeGreaterThan(20);
    expect(a.jumps).toBeGreaterThan(0);
    expect(a).toEqual(b);
  });

  test('a jump goes up and lands again; a jump on the ground only', () => {
    let g = step(newGame(), { type: 'jump' });
    expect(g.onGround).toBe(false);
    const peak = run(g, 5).y;
    expect(peak).toBeGreaterThan(3);
    g = run(g, 20);
    expect(g.onGround).toBe(true);
    expect(g.y).toBe(0);
    // A second jump in the air does nothing (same state object).
    const air = step(newGame(), { type: 'jump' });
    expect(step(air, { type: 'jump' })).toBe(air);
  });

  test('a key takes the controls from the autopilot; a jumps back', () => {
    const g = step(newGame(), { type: 'jump' });
    expect(g.auto).toBe(false);
    expect(step(g, { type: 'auto' }).auto).toBe(true);
  });

  test('hitting a cactus ends the run; a restart keeps the best score; space on game over restarts', () => {
    // Take the controls (a jump turns the autopilot off), then ride into a cactus.
    let g = step(newGame(), { type: 'jump' });
    expect(g.auto).toBe(false);
    for (let i = 0; i < 900 && !g.over; i++) g = step(g, { type: 'tick' });
    expect(g.over).toBe(true);
    expect(g.best).toBeGreaterThanOrEqual(g.score);
    const r = step(g, { type: 'restart' });
    expect(r.over).toBe(false);
    expect(r.score).toBe(0);
    expect(r.best).toBe(g.best);
    expect(step(g, { type: 'jump' }).over).toBe(false);
  });

  test('cacti spawn at the right edge and never beyond the canvas', () => {
    let g = newGame();
    for (let i = 0; i < 800; i++) {
      g = step(g, { type: 'tick' });
      for (const c of g.cacti) expect(c.x).toBeLessThanOrEqual(76);
    }
  });
});
