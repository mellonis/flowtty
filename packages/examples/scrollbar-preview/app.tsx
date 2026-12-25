// The scrollbar-preview screen; index.tsx mounts it on a TtyBackend.
//
// What it shows: the bar painted from a look object — thumb glyph, track
// glyph, and a dim flag for each — the `scrollbar={{ thumb, track, thumbDim,
// trackDim }}` shape this screen existed to choose, and the prop `<ScrollBox>`
// and `<ScrollList>` now take. The strip on top shows every preset's bar side
// by side on the SAME scroll position, so the looks can be compared at a
// glance; the pane below runs one of them over long real-looking content,
// where the look is actually judged. The bar here is a local copy of the
// production thumb math (`barCells`), kept while this app is a throwaway.
//
// Keys: [1-8] preset · [ ] prev/next · d thumb dim · t track dim · g/G glyph ·
//       space auto-scroll · ↑↓ home end PgUp PgDn wheel scroll · q quit.
import React, { useEffect, useRef, useState } from 'react';
import {
  Box, Text, HelpBar, ScrollList,
  useApp, useInput, useTicker,
  type Color, type Key, type ScrollBoxHandle, type ScrollMetrics,
} from '@flowtty/react';

// ── the look ────────────────────────────────────────────────────────────────

interface BarLook {
  thumb: string;
  track: string;
  thumbDim: boolean;
  trackDim: boolean;
}

const THUMB_GLYPHS = ['█', '▐', '▓', '▒', '•', '▪', '⣿'];
const TRACK_GLYPHS = ['│', '·', '⋮', '░', '⠂', '┆'];

interface Preset extends BarLook { name: string }

// The bar as it used to ship (bright thumb), the shipped default (the thumb
// dimmed — this screen is why), and the candidates from the discussion: half
// block, dots, halftone and braille. The dim flag is a knob of its own — that
// is the point.
const PRESETS: Preset[] = [
  { name: 'today',    thumb: '█', track: '│', thumbDim: false, trackDim: true },
  { name: 'dimmed',   thumb: '█', track: '│', thumbDim: true,  trackDim: true },
  { name: 'flip',     thumb: '█', track: '│', thumbDim: true,  trackDim: false },
  { name: 'half',     thumb: '▐', track: '│', thumbDim: false, trackDim: true },
  { name: 'halfdim',  thumb: '▐', track: '│', thumbDim: true,  trackDim: true },
  { name: 'dots',     thumb: '•', track: '·', thumbDim: false, trackDim: true },
  { name: 'shade',    thumb: '▓', track: '░', thumbDim: false, trackDim: true },
  { name: 'braille',  thumb: '⣿', track: '⠂', thumbDim: false, trackDim: true },
];

// ── the bar itself ──────────────────────────────────────────────────────────

// The thumb math, copied from ScrollBox's Scrollbar: the thumb is the
// viewport's share of the content, its start follows scrollTop. `thumbRatio`
// is viewportHeight / contentHeight of the pane the bar belongs to; `fraction`
// is scrollTop / maxScrollTop. One list of cells, painted big (the live bar)
// or small (the comparison strip) as needed.
function barCells(height: number, look: BarLook, fraction: number, thumbRatio: number): Array<{ ch: string; dim: boolean }> {
  if (height <= 0) return [];
  const thumb = Math.max(1, Math.min(height, Math.round(height * thumbRatio)));
  const start = Math.round(fraction * (height - thumb));
  return Array.from({ length: height }, (_, i) => {
    const on = i >= start && i < start + thumb;
    return { ch: on ? look.thumb : look.track, dim: on ? look.thumbDim : look.trackDim };
  });
}

/** The live bar: an overlay of the scrolled pane, in its `paddingRight`
 *  column — exactly where ScrollBox puts its own. */
function PreviewBar({ height, look, fraction, thumbRatio }: {
  height: number; look: BarLook; fraction: number; thumbRatio: number;
}): React.ReactNode {
  const cells = barCells(height, look, fraction, thumbRatio);
  if (cells.length === 0) return null;
  return (
    <Box position="absolute" top={0} right={0} width={1} flexDirection="column">
      {cells.map((c, i) => <Text key={i} dim={c.dim} selectable={false}>{c.ch}</Text>)}
    </Box>
  );
}

// ── the content ─────────────────────────────────────────────────────────────

interface Row { line: string; color?: Color }

const MESSAGES: Array<{ line: string; color?: Color }> = [
  { line: 'build    214 modules compiled in 1.8s' },
  { line: 'test     41 specs passed · wrap.spec' },
  { line: 'http     GET /api/things 200 in 34ms' },
  { line: 'cache    hit ratio 0.92 over 1 200 keys' },
  { line: 'warn     slow query 812ms on rows', color: 'yellow' },
  { line: 'error    retry 1/3: connection reset', color: 'red' },
  { line: 'sync     pushed 12 objects to remote' },
  { line: 'lint     no problems found' },
  { line: 'paint    frame 4.2ms · 128 cells changed' },
  { line: 'bundle   dist/index.js 84.2 kB' },
  { line: 'deploy   staging updated · build #4127 · healthcheck green' },
  { line: 'ok       everything that was checked is checked', color: 'green' },
];

const ROWS: Row[] = Array.from({ length: 500 }, (_, i) => ({
  ...MESSAGES[i % MESSAGES.length]!,
  line: `12:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')} ${MESSAGES[i % MESSAGES.length]!.line}`,
}));

const EMPTY: ScrollMetrics = {
  contentHeight: 0, viewportHeight: 0, scrollTop: 0, maxScrollTop: 0,
  contentWidth: 0, viewportWidth: 0, scrollLeft: 0, maxScrollLeft: 0,
};
const MINI_HEIGHT = 5;

const nextGlyph = (glyphs: readonly string[], current: string): string =>
  glyphs[(Math.max(0, glyphs.indexOf(current)) + 1) % glyphs.length]!;

// ── the screen ──────────────────────────────────────────────────────────────

export function App(): React.ReactNode {
  const { exit } = useApp();
  // Preset 2 — the shipped bar with a dimmed thumb — is where the walk starts.
  const [presetIdx, setPresetIdx] = useState(1);
  const [look, setLook] = useState<BarLook>({ ...PRESETS[1]! });
  const [auto, setAuto] = useState(true);
  const [metrics, setMetrics] = useState<ScrollMetrics>(EMPTY);
  const metricsRef = useRef<ScrollMetrics>(EMPTY);
  const scrollRef = useRef<ScrollBoxHandle>(null);
  const dirRef = useRef(1);

  // Auto-scroll: a slow bounce down and back, so the thumb moves and each look
  // can be judged on the move — the walk is where "heavy" shows itself.
  const tick = useTicker({ interval: 70, active: auto });
  useEffect(() => {
    if (!auto) return;
    const m = metricsRef.current;
    if (m.maxScrollTop <= 0) return;
    const step = Math.max(1, Math.round(m.maxScrollTop / 240));
    let next = m.scrollTop + dirRef.current * step;
    if (next >= m.maxScrollTop) { next = m.maxScrollTop; dirRef.current = -1; }
    else if (next <= 0) { next = 0; dirRef.current = 1; }
    if (next !== m.scrollTop) scrollRef.current?.scrollTo(next);
  }, [tick, auto]);

  const applyPreset = (i: number) => {
    setPresetIdx(i);
    setLook({ ...PRESETS[i]! });
    dirRef.current = 1;
    scrollRef.current?.scrollToStart();
  };

  useInput((key: Key) => {
    if (key.ctrl || key.meta) return false;
    const m = metricsRef.current;
    switch (key.name) {
      case 'q': case 'escape': exit(); return true;
      case ' ': setAuto((a) => !a); return true;
      case 'd': setLook((l) => ({ ...l, thumbDim: !l.thumbDim })); return true;
      case 't': setLook((l) => ({ ...l, trackDim: !l.trackDim })); return true;
      case 'g': setLook((l) => ({ ...l, thumb: nextGlyph(THUMB_GLYPHS, l.thumb) })); return true;
      case 'G': setLook((l) => ({ ...l, track: nextGlyph(TRACK_GLYPHS, l.track) })); return true;
      case '[': applyPreset((presetIdx + PRESETS.length - 1) % PRESETS.length); return true;
      case ']': applyPreset((presetIdx + 1) % PRESETS.length); return true;
      case 'up': scrollRef.current?.scrollTo(Math.max(0, m.scrollTop - 1)); return true;
      case 'down': scrollRef.current?.scrollTo(Math.min(m.maxScrollTop, m.scrollTop + 1)); return true;
      case 'home': scrollRef.current?.scrollToStart(); return true;
      case 'end': scrollRef.current?.scrollToEnd(); return true;
      default: {
        const n = Number(key.name);
        if (Number.isInteger(n) && n >= 1 && n <= PRESETS.length) { applyPreset(n - 1); return true; }
        return false;
      }
    }
  }, { fallback: true });

  const thumbRatio = metrics.contentHeight > 0 ? metrics.viewportHeight / metrics.contentHeight : 1;
  const fraction = metrics.maxScrollTop > 0 ? metrics.scrollTop / metrics.maxScrollTop : 0;
  const preset = PRESETS[presetIdx]!;
  const custom = look.thumb !== preset.thumb || look.track !== preset.track
    || look.thumbDim !== preset.thumbDim || look.trackDim !== preset.trackDim;
  const lookLabel = `thumb '${look.thumb}'${look.thumbDim ? ' dim' : ' bright'} · track '${look.track}'${look.trackDim ? ' dim' : ' bright'}`;
  const help = `preset ${presetIdx + 1}/${PRESETS.length} ${preset.name}${custom ? ' (tweaked)' : ''} · ${lookLabel}  |  [1-${PRESETS.length}] preset  [ ] prev/next  d thumb dim  t track dim  g/G glyph  space auto  q quit`;

  return (
    <Box flexDirection="column" flexGrow={1} flexShrink={1}>
      {/* The comparison strip: every preset's bar, same position, same ratio. */}
      <Box flexDirection="column" flexShrink={0}>
        <Text bold> scrollbar variants — every bar shows the same scroll position</Text>
        <Box flexDirection="row" flexShrink={0}>
          {PRESETS.map((p, i) => {
            const l = i === presetIdx ? look : p;
            return (
              <Box key={p.name} flexDirection="column" width={10}>
                <Text inverse={i === presetIdx} bold={i === presetIdx}>{`${i + 1} ${p.name}`.padEnd(10)}</Text>
                <Text dim>{`${l.thumb}${l.thumbDim ? 'd' : ' '}/${l.track}${l.trackDim ? 'd' : ' '}`.padEnd(10)}</Text>
                {barCells(MINI_HEIGHT, l, fraction, thumbRatio).map((c, j) => (
                  <Text key={j} dim={c.dim} selectable={false}>{'      ' + c.ch}</Text>
                ))}
              </Box>
            );
          })}
        </Box>
        <Text dim> the pane below runs the highlighted preset over 500 rows; the strip above follows it</Text>
      </Box>

      {/* The live pane: long content, the bar in the one reserved column. */}
      <Box
        flexDirection="column"
        flexGrow={1}
        flexShrink={1}
        border="single"
        borderTitle={`live · preset ${presetIdx + 1} ${preset.name}${custom ? ' (tweaked)' : ''}`}
      >
        <ScrollList
          items={ROWS}
          renderItem={(row: Row) => <Text wrap="truncate" color={row.color}>{row.line}</Text>}
          flexGrow={1}
          flexShrink={1}
          anchor="top"
          paddingRight={1}
          // Both callbacks carry the metrics: `onMetrics` on the heights (it
          // stays quiet while only the position changes) and `onScroll` on
          // every asked-for position — the bar follows the latter.
          onMetrics={(m) => { metricsRef.current = m; setMetrics(m); }}
          onScroll={(_o, m) => { metricsRef.current = m; setMetrics(m); }}
          ref={scrollRef}
        >
          <PreviewBar height={metrics.viewportHeight} look={look} fraction={fraction} thumbRatio={thumbRatio} />
        </ScrollList>
      </Box>

      <HelpBar>{help}</HelpBar>
    </Box>
  );
}
