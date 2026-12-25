// The Chrome T-Rex runner as a pure reducer, so the same game is driven by a
// timer in the scene and stepped directly in a test. Cacti come from a seeded
// generator: the autopilot's run is the same run on every start — and in every
// recording.
export const W = 76;       // the canvas content width the scene draws into
export const H = 9;        // its height (the ground line is the last row)

export const DINO_X = 2;   // dino's left column
export const DINO_W = 4;
export const DINO_H = 4;
export const CACTUS_W = 2;

const GRAVITY = 0.4;       // cells per tick²
const JUMP_V = 2.0;        // cells per tick — ~5 cells high, 10 ticks in the air

export type Action =
  | { type: 'tick' }
  | { type: 'jump' }
  | { type: 'auto' }
  | { type: 'restart' };

export interface Cactus {
  x: number;               // left column (float; the painter rounds)
  h: number;               // 2 or 3 rows tall
}

export interface Game {
  y: number;               // dino's feet, cells above the ground (0 = standing)
  vy: number;              // vertical speed, cells per tick
  onGround: boolean;
  frame: number;           // ticks, for the run animation
  cacti: Cactus[];
  dist: number;            // distance travelled (float)
  nextAt: number;          // dist at which the next cactus spawns
  speed: number;           // cells per tick, grows with the score
  score: number;
  best: number;            // best this session, kept across restarts
  seed: number;
  over: boolean;
  auto: boolean;           // the autopilot jumps until a key takes over
  jumps: number;
}

// mulberry32 — tiny, deterministic, good enough to pick cactus heights and gaps.
function next(seed: number): { value: number; seed: number } {
  let t = (seed + 0x6d2b79f5) | 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return { value: ((r ^ (r >>> 14)) >>> 0) / 4294967296, seed: t };
}

export function newGame(seed = 7, best = 0): Game {
  return {
    y: 0, vy: 0, onGround: true, frame: 0, cacti: [],
    dist: 0, nextAt: 30, speed: 1, score: 0, best,
    seed, over: false, auto: true, jumps: 0,
  };
}

/** The dino's box and a cactus's box overlap — horizontal and vertical. */
function hits(g: Game, c: Cactus): boolean {
  if (c.x >= DINO_X + DINO_W || c.x + CACTUS_W <= DINO_X) return false;
  // The dino's feet are at `round(y)`; the cactus's top is at `h - 1`.
  return Math.round(g.y) <= c.h - 1;
}

/** The autopilot jumps when the nearest cactus is about to reach the dino —
 *  far enough ahead that the dino is in the air as it passes. */
function wantJump(g: Game): boolean {
  if (!g.onGround) return false;
  const front = DINO_X + DINO_W;
  let nearest: Cactus | null = null;
  for (const c of g.cacti) {
    if (c.x + CACTUS_W > DINO_X && (nearest === null || c.x < nearest.x)) nearest = c;
  }
  if (nearest === null) return false;
  const gap = nearest.x - front;
  // The airtime is 10 ticks at any speed (2·JUMP_V / GRAVITY); the cactus
  // moves speed × 10 cells under the dino in that time. Jump when the gap is
  // ~3 ticks of travel, so the dino is already high when the cactus reaches
  // it and lands after it has passed.
  return gap <= g.speed * 3;
}

export function step(g: Game, action: Action): Game {
  if (action.type === 'auto') return { ...g, auto: true };
  if (action.type === 'restart' || (action.type === 'jump' && g.over)) {
    return newGame(g.seed, Math.max(g.best, g.score));
  }
  if (action.type === 'jump') {
    if (!g.onGround || g.over) return g;
    // A key takes the controls from the autopilot.
    return { ...g, vy: JUMP_V, onGround: false, auto: false, jumps: g.jumps + 1 };
  }
  if (g.over) return g;

  const frame = g.frame + 1;
  let { y, vy, onGround } = g;
  if (!onGround) {
    vy -= GRAVITY;
    y += vy;
    if (y <= 0) { y = 0; vy = 0; onGround = true; }
  }

  const speed = Math.min(2.6, 1 + g.score * 0.05);
  const dist = g.dist + speed;
  const cacti = g.cacti
    .map((c) => ({ ...c, x: c.x - speed }))
    .filter((c) => c.x + CACTUS_W > 0);

  let nextAt = g.nextAt;
  let seed = g.seed;
  if (dist >= nextAt) {
    const a = next(seed); const b = next(a.seed);
    seed = b.seed;
    cacti.push({ x: W, h: a.value < 0.35 ? 3 : 2 });
    // The gap in cells grows with the speed so the gap in ticks stays ~20–40.
    nextAt = dist + (20 + b.value * 20) * speed;
  }

  const score = Math.floor(dist / 14);
  const nextG: Game = { ...g, frame, y, vy, onGround, cacti, dist, nextAt, speed, score, seed };

  // Collision (after moving): the dino's feet at round(y), the cactus's top h−1.
  if (cacti.some((c) => hits(nextG, c))) {
    return { ...nextG, over: true, best: Math.max(g.best, score), auto: g.auto };
  }
  // The autopilot jumps from the settled state.
  if (nextG.auto && wantJump(nextG)) {
    return { ...nextG, vy: JUMP_V, onGround: false, jumps: g.jumps + 1 };
  }
  return nextG;
}
