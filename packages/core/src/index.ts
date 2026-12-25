// Public API for app code AND component authors.
//
// Framework-agnostic — no React, no yoga, no node-specific globals (yoga is
// hidden behind the host primitives; app code never sees it).
//
// Adapter authors (people writing a renderer config for React, Vue, Svelte,
// etc.) should import from `@flowtty/core/host` instead — that subpath
// exposes Instance / createInstance / appendChild / paint / computeLayout
// and the rest of the host primitives.

// ─── Data model + Backend interface ──────────────────────────────────────────
export { Buffer } from './cells.js';
export type { Cell, ContinuationMark, Style } from './cells.js';
export { NAMED_KEYS } from './keys.js';
export type { Key, KeyName, NamedKey, MouseButton } from './keys.js';
export type { Backend } from './backend.js';
export type { CapturedScopes } from './host/selection.js';
export { colorSchemeOf, rgbToHex, UNKNOWN_COLOR_SCHEME } from './colorScheme.js';
export type { ColorScheme, TerminalColorScheme } from './colorScheme.js';

// ─── Component-author types ──────────────────────────────────────────────────
// Component authors building Box-shaped widgets reach for BoxProps;
// chrome helpers reach for the wrap / border / visual-line types.
export type { BoxProps, PaintSurface, ScrollMetrics, TextRun, TextStyle, WrapContinuation } from './host/host.js';
export { takeWarnings } from './warnings.js';
export { isPrintable } from './keys.js';
export type { BorderStyle, BorderChars, GridChars } from './host/borders.js';
export { DEFAULT_BORDER_STYLE, GRID_CHARS } from './host/borders.js';
export type { WrapMode, WrappedLine } from './wrap.js';
export type { VisualLine } from './visualLines.js';

// ─── Pure utilities for app code ─────────────────────────────────────────────
export { wrapText, wrapTextLines } from './wrap.js';
export { splitVisualLines } from './visualLines.js';
export { windowAround } from './windowAround.js';
export { brailleGrid, type BrailleGrid } from './braille.js';
export { charWidth } from './displayWidth.js';
export { graphemes, clusterWidth, stringWidth, fitClusters, prevGrapheme, nextGrapheme, setWidthPolicy, widthPolicy } from './graphemes.js';
export type { WidthPolicy } from './graphemes.js';
export { NAMED_COLORS } from './colors.js';
export type { NamedColor, Color } from './colors.js';

// ─── Reducer exports (for advanced widget authors) ───────────────────────────
// Each reducer module exports a `reduce` function; re-export them under
// distinct public names so a single import surface doesn't collide.
export { reduce as editorReducer } from './editor.js';
export type { EditorState, EditorAction, EditorOptions } from './editor.js';
export { inputRows, caretPosition, rowIndexAt } from './inputRows.js';
export type { InputRow } from './inputRows.js';

export { reduce as selectReducer, visibleIndices } from './selectReducer.js';
export type { SelectItem, SelectState, SelectAction } from './selectReducer.js';

export { reduce as multiSelectReducer } from './multiSelectReducer.js';
export type { MultiSelectState, MultiSelectAction, MultiSelectOptions } from './multiSelectReducer.js';
