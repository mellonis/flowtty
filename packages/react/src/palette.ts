// The default colours components draw with, in one table, so every component
// agrees on what success, error, focus and a link look like — docs/components.md
// (default colours). Every value but the diff bands and the field band is a
// NAMED ANSI colour — the terminal's own palette decides how it looks, and
// 256 / 16-colour downgrades apply. The diff bands are dark hex grounds, the
// field band is an explicit rgb() that needs a light ground in every theme.
//
// A component's default comes from here; a caller's own prop (`styles`,
// `color`, `proseColors`, `tokenColors` …) still wins over it.
import type { Color, ColorScheme } from '@flowtty/core';

export interface Palette {
  /** Done / ok — TaskList ✓, Checkbox on, added diff lines. */
  success: Color;
  /** Failed — TaskList ✗, removed diff lines. */
  error: Color;
  /** A caveat — TaskList skipped ↓. */
  warning: Color;
  /** Secondary accents — prose headings, code, list markers. */
  info: Color;
  /** Emphasis — heading1, syntax keywords, entities. */
  accent: Color;
  /** Tertiary accents — heading3, types, commands, tags. */
  secondary: Color;
  /** A hyperlink label on a LIGHT ground — <Link>, prose links. */
  link: Color;
  /** A hyperlink label on a DARK ground — the same role, brighter: plain `blue`
   *  is near-invisible on a dark theme (ANSI 34 on black is ~2:1). */
  linkOnDark: Color;
  /** The focused control — field frames, list cursor, checkbox marker. */
  focus: Color;
  /** A travelling highlight — <Shimmer>. */
  highlight: Color;
  /** The band behind added / removed diff rows (<Markdown diffBackground>). */
  diffAddBg: Color;
  /** See `diffAddBg`. */
  diffRemoveBg: Color;
  /** The band behind a focused field — TextInput, TextArea, Select. */
  fieldBg: Color;
  /** Text on the field band — readable on the light ground. */
  fieldFg: Color;
  /** Placeholder / ghost on the field band. */
  fieldFaded: Color;
}

export const PALETTE: Palette = {
  success: 'green',
  error: 'red',
  warning: 'yellow',
  info: 'cyan',
  accent: 'magenta',
  secondary: 'blue',
  link: 'blue',
  linkOnDark: 'blueBright',
  focus: 'cyan',
  highlight: 'white',
  diffAddBg: '#003b00',
  diffRemoveBg: '#3b0000',
  fieldBg: 'rgb(211,211,211)',
  fieldFg: 'black',
  fieldFaded: 'rgb(105,105,105)',
};

export type PaletteRole = keyof Palette;

/**
 * The ink a hyperlink takes on the terminal's scheme: `link` (blue) on a light
 * ground, `linkOnDark` (blueBright) on a dark one — plain blue reads ~2:1 on a
 * dark theme. `'unknown'` gives undefined: the surrounding ink shows through
 * (the terminal's own foreground, which it chose to contrast with its ground),
 * and the underline plus the OSC 8 target still say "link". A caller's own
 * `color` / `proseColors.link` always wins over this.
 */
export function linkInk(scheme: ColorScheme): Color | undefined {
  if (scheme === 'dark') return PALETTE.linkOnDark;
  if (scheme === 'light') return PALETTE.link;
  return undefined;
}
