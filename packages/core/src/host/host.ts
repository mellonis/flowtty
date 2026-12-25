import { stringWidth } from '../graphemes.js';
import type { Key } from '../keys.js';
import { Align, Display, Edge, FlexDirection, Gutter, Justify, MeasureMode, PositionType, Wrap, type Yoga, type YogaNode } from './yoga.js';
import { wrapText, type WrapMode } from '../wrap.js';
import type { BorderStyle } from './borders.js';
import type { Cell, Style } from '../cells.js';
import type { Rect } from './layout.js';
import type { Color } from '../colors.js';
import { noteWarning } from '../warnings.js';

// The host has a single element type by design: Text is sugar for Box.
export type HostType = 'flowtty-box';

/** A row of text a component wrapped itself, and how it rejoins the row below —
 *  see `BoxProps.wrapContinues`. */
export interface WrapContinuation {
  /** What the wrap dropped at the break: `' '` at a word boundary, `''` where
   *  it cut through a word. */
  dropped: string;
  /** First cell of the row's own text, as an offset into the box's content
   *  rect — past any chrome the component painted in front of it (a code
   *  block's gutter, a blockquote's bar). Default 0. */
  textStart?: number;
  /** Cells of the box's content rect this row's own text covers, counted from
   *  `textStart`, padding the component added excluded. */
  textWidth: number;
}

/** What a box's `onPaint` hook draws into: its content rect (the box minus
 *  border and padding) in local cells — (0, 0) is the rect's top-left corner.
 *  Every write is clipped to the rect and to whatever clip the box inherited;
 *  a wide glyph in the last column is blanked, never torn. The style given is
 *  laid over the box's own ink and ground, so a bare `set` keeps them. The
 *  hook runs on every paint, after the box's own background, border and text,
 *  and before its children — a layer under them. See docs/layout.md (drawing
 *  cell by cell). */
export interface PaintSurface {
  /** The content rect's width in cells. */
  readonly width: number;
  /** The content rect's height in cells. */
  readonly height: number;
  /** Write one cluster at a local cell. `style` is laid over the box's own
   *  colors: fields left out keep them. */
  set(x: number, y: number, char: string, style?: TextStyle): void;
  /** The cell at a local cell as it stands right now (this box's own text and
   *  earlier writes) — a layer can read what is under it. A local cell outside
   *  the rect reads as a blank. */
  get(x: number, y: number): Cell;
  /** Fill a rectangle of local cells with one cluster (default a space). */
  fill(x: number, y: number, width: number, height: number, char?: string, style?: TextStyle): void;
  /** Write a run of text at a local cell, cluster by cluster (wide glyphs take
   *  two columns; one that cannot fit is blanked). The way to draw a chart's
   *  axis labels or a legend. */
  text(x: number, y: number, text: string, style?: TextStyle): void;
}

export interface BoxProps {
  /** Fixed size in cells. Strings like '100%' use Yoga's percentage sizing. */
  width?: number | string;
  height?: number | string;
  flexDirection?: 'row' | 'column';
  /** Default 'static' (Yoga's stack flow). 'absolute' positions via top/left/right/bottom relative to the nearest non-static ancestor. */
  position?: 'static' | 'absolute';
  top?: number;
  left?: number;
  right?: number;
  bottom?: number;
  /** Main-axis alignment of children (flexbox). */
  justifyContent?: 'flex-start' | 'flex-end' | 'center' | 'space-between' | 'space-around' | 'space-evenly';
  /** Cross-axis alignment of children. */
  alignItems?: 'flex-start' | 'flex-end' | 'center' | 'stretch';

  /** The box's text as styled pieces of ONE line of text: they are joined,
   *  measured and wrapped together as a single paragraph, and each piece paints
   *  with its own style on top of the box's text style. `<Text>` builds this from
   *  `<Span>` children. When set, it replaces the box's direct text children. */
  runs?: TextRun[];
  // Text wrap mode for direct text children (default: 'none').
  wrap?: 'wrap' | 'truncate' | 'none';
  // Text styling applied to direct text children. `color` also reaches every
  // descendant that sets none of its own, the way `backgroundColor` does;
  // 'default' resets the subtree to the terminal's own foreground.
  color?: Color;
  bold?: boolean;
  dim?: boolean;
  underline?: boolean;
  inverse?: boolean;
  strikethrough?: boolean;
  // OSC 8 hyperlink target for this box's text. Emitted as a clickable link by
  // backends that support it; ignored (text still renders) by those that don't.
  link?: string;
  // Box background fill:
  backgroundColor?: Color;
  // Border drawn around the box (one cell on each side). When set, Yoga
  // reserves 1 cell on each edge so border doesn't overlap content.
  border?: BorderStyle;
  // Color for border glyphs — same string format as `color` (named or truecolor).
  // Defaults to the box's effective text color (own `color`, else the
  // inherited one). Set to 'default' to keep the terminal's own foreground.
  borderColor?: Color;
  // Background color for border cells. Defaults to the box's effective
  // background (own backgroundColor, else the inherited one) so a filled box's
  // border ring shares its fill. Set to 'default' to keep border cells on the
  // terminal default background.
  borderBackgroundColor?: Color;
  // Text painted into the top border line (after the corner + 1 edge piece).
  // No-op unless `border` is set. Long titles are truncated with `…` to leave
  // at least 1 edge piece on each side. Painted with the same color as the border.
  borderTitle?: string;
  // Padding (cells). Per-edge wins over axis wins over shorthand.
  // E.g. paddingTop overrides paddingY which overrides padding.
  padding?: number;
  paddingX?: number;
  paddingY?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  // Margin (cells). Per-edge wins over axis wins over shorthand.
  // Negative values are allowed (Yoga supports overlap layouts).
  margin?: number;
  marginX?: number;
  marginY?: number;
  marginTop?: number;
  marginRight?: number;
  marginBottom?: number;
  marginLeft?: number;
  // Gap between flex children (cells). Per-axis wins over shorthand.
  // CSS convention: rowGap = gap BETWEEN rows (vertical spacing in column flex);
  // columnGap = gap BETWEEN columns (horizontal spacing in row flex).
  gap?: number;
  rowGap?: number;
  columnGap?: number;
  // Flex sizing. Defaults match Yoga (NOT CSS):
  //   flexGrow:   0  (no expansion into leftover space)
  //   flexShrink: 0  (no shrink under deficit — CSS default is 1)
  //   flexBasis:  'auto'  (use width/height as initial size)
  flexGrow?: number;
  flexShrink?: number;
  flexBasis?: number | 'auto' | `${number}%`;
  // Multi-line flex: 'wrap' / 'wrap-reverse' lets children flow onto additional lines
  // when they overflow the main axis. Default 'nowrap'.
  flexWrap?: 'nowrap' | 'wrap' | 'wrap-reverse';
  /** Cross-axis distribution of wrap lines. Only effective when flexWrap is 'wrap' or 'wrap-reverse'
   *  AND the parent has extra cross-axis space. Default 'flex-start'. */
  alignContent?: 'flex-start' | 'flex-end' | 'center' | 'space-between' | 'space-around' | 'space-evenly' | 'stretch';
  /** Minimum cell size — Yoga prevents the box from shrinking below this.
   *  Accepts a number (cells) or a percent string (e.g. '50%'). Undefined = no minimum. */
  minWidth?: number | `${number}%`;
  maxWidth?: number | `${number}%`;
  minHeight?: number | `${number}%`;
  maxHeight?: number | `${number}%`;
  /** Width / height ratio. Yoga derives the missing dimension from the constrained one.
   *  CSS convention: `aspectRatio: 2` = twice as wide as tall; `0.5` = twice as tall as wide; `1` = square. */
  aspectRatio?: number;
  /** 'none' removes this box and all descendants from layout (siblings don't reserve space for it,
   *  and paint skips the subtree). Default 'flex'. Useful for conditional UI without unmounting. */
  display?: 'flex' | 'none';
  /** Draw into this box's content rect cell by cell, on every paint — the
   *  paint hook a canvas (or a chart) is built on. Runs after the box's own
   *  background, border and text and before its children. See `PaintSurface`
   *  and docs/layout.md (drawing cell by cell). */
  onPaint?: (surface: PaintSurface) => void;
  /** Fires after layout with this box's computed rect. Use to read allocated dimensions
   *  for responsive rendering (e.g. paginating an article reader). **Diff before setState** —
   *  this fires on EVERY paint, and unconditionally calling setState with a new object
   *  will infinite-loop. Pattern:
   *    onLayout={(r) => { if (!size || size.width !== r.width || size.height !== r.height) setSize(r); }} */
  onLayout?: (rect: Rect) => void;
  /** A click on this box: the left button pressed and released in one cell
   *  over it, with no drag between. The nearest box with a handler up the
   *  chain from the topmost box under the cell gets it, once, with the mouse
   *  key; the press and the release are then withheld from `useInput`. A
   *  click does not focus the box: call `focus()` in the handler if it
   *  should. See docs/input.md (clicks and hover). */
  onClick?: (key: Key) => void;
  /** The pointer entered (`true`) or left (`false`) this box — only on a
   *  change. Needs the backend's `mouse: { hover: true }`; `useHover()` wraps
   *  it. See docs/input.md (clicks and hover). */
  onHoverChange?: (hovered: boolean) => void;
  /** Adapter-internal: the input scope the box was rendered in. The mouse
   *  controller skips a box whose scope is muted (`inert`, an open dialog).
   *  The React adapter sets it; app code never does. */
  mouseScope?: { isMuted(): boolean };
  /** Stacking order within the same paint pass. Higher values paint on top.
   *  Default 0. Tree order is the tiebreaker. Does NOT cross pass boundaries:
   *  absolutes always overlay stack-flow regardless of zIndex. */
  zIndex?: number;
  /** Clip descendants to this box's content rect. Default 'visible' (no clipping).
   *  'hidden' clips ALL descendant writes including their backgrounds and borders.
   *  Does NOT clip this box's own background or border (those are this box's own area). */
  overflow?: 'visible' | 'hidden';
  /** Restyle what is ALREADY painted under this box instead of covering it:
   *  `'dim'` dims those cells and keeps their characters and colors — the scrim
   *  behind a modal. Painted before the box's own background, border, text and
   *  children, which therefore stay bright. `dim` is a flag on a cell, not an
   *  opacity, so stacked backdrops never darken anything twice. */
  backdrop?: 'dim';
  /** Scroll the content up by this many rows (0 = top). Setting either scroll
   *  prop makes the box a scroll viewport: it clips like `overflow: 'hidden'`
   *  and paints its flow children shifted. The value is clamped to the scrollable
   *  range at paint time, against the content's CURRENT height — so it never
   *  needs a second frame to catch up. `position: 'absolute'` children are
   *  overlays: they neither scroll nor count as content (a scrollbar, a
   *  "new messages" badge). */
  scrollTop?: number;
  /** Like `scrollTop`, but counted from the END of the content: 0 pins the last
   *  rows into view and keeps them there as content grows. Wins over `scrollTop`
   *  when both are set. */
  scrollBottom?: number;
  /** Scroll the content left by this many columns (0 = left edge): the
   *  horizontal twin of `scrollTop`. Setting it makes the box a scroll viewport
   *  too; flow children are painted (and hit-tested) shifted left by this many
   *  columns and clipped to the content rect, while the box's own border,
   *  background and text stay put. `position: 'absolute'` children are overlays
   *  that neither scroll nor count as content. No `scrollRight` twin: the
   *  caller clamps against `maxScrollLeft` from `onScrollMetrics`. */
  scrollLeft?: number;
  /** Fires every paint (diff before setState, like onLayout) with the numbers a
   *  scrolling component needs: content and viewport sizes, the effective
   *  (clamped) `scrollTop` / `scrollLeft`, and their maxima. */
  onScrollMetrics?: (metrics: ScrollMetrics) => void;
  /** Confine a drag-selection that starts inside this box to its content rect —
   *  inside its border and padding, and inside whatever clips it. A pane, a
   *  dialog or a scroll viewport marked this way can be swept end to end
   *  without the drag running into the neighbour or picking up border glyphs.
   *  The nearest scoped ancestor-or-self wins; with none, a drag selects across
   *  the whole frame, as the terminal's own selection does.
   *  See docs/input.md (selection). */
  selectionScope?: boolean;
  /** Say that this box's text carries on at the start of the row below it, with
   *  no line break between them in the source — so a drag-selection copies the
   *  two rows as one line.
   *
   *  `dropped` is exactly what the wrap ate at the break: `' '` at a word
   *  boundary, `''` where it cut through a run of characters. `textStart` and
   *  `textWidth` say which cells of this box's content rect the row's own text
   *  actually covers, so neither the chrome in front of it nor the padding
   *  after it (a code block's gutter, its diff band) is copied as content — and
   *  a trailing space that belongs to the text is.
   *
   *  Only for a component that wraps text ITSELF and paints each resulting row
   *  as its own box (`<Markdown>` does): text this box wraps is marked by the
   *  painter without any help. Neither layout nor paint is affected — it is
   *  read when a drag ends. See docs/writing-a-component.md (soft wrap) and
   *  docs/input.md (selection). */
  wrapContinues?: WrapContinuation;
  /** Whether a drag-selection may cover this box. Default true, and inherited:
   *  `false` takes the box's whole rect out of every selection, children
   *  included — nothing there is highlighted or copied. For a password field,
   *  chrome that is not text, or a region whose content is not the point. */
  selectable?: boolean;
}

export interface ScrollMetrics {
  contentHeight: number;
  viewportHeight: number;
  scrollTop: number;
  maxScrollTop: number;
  contentWidth: number;
  viewportWidth: number;
  scrollLeft: number;
  maxScrollLeft: number;
}

/** One styled piece of a box's text — see `BoxProps.runs`. */
export interface TextRun {
  text: string;
  color?: Color;
  backgroundColor?: Color;
  bold?: boolean;
  dim?: boolean;
  underline?: boolean;
  inverse?: boolean;
  strikethrough?: boolean;
  link?: string;
}

/** The visual part of a TextRun — what a piece of text carries, without the text
 *  itself. The shape a component's role → style map uses (see ProgressBar's
 *  `styles`), and the fields <Text> takes. */
export type TextStyle = Omit<TextRun, 'text'>;

export interface Instance {
  type: 'box';
  props: BoxProps;
  yogaNode: YogaNode;
  children: Array<Instance | TextInstance>;
  /** The props the Yoga node was last configured from — what `applyProps`
   *  compares the next ones against. Set by `applyProps` only. */
  applied?: BoxProps;
}

export interface TextInstance {
  type: 'text';
  text: string;
  parent?: Instance;
}

/**
 * Adapter-facing root container: a list of top-level Instances plus the loaded
 * Yoga module. Each framework adapter (React reconciler, Vue, …) builds one of
 * these and passes it to `computeLayout` + `paint`. Lives in host so layout /
 * paint (in core) can depend on it without pulling in any adapter code.
 */
export interface Container {
  children: Instance[];
  Yoga: Yoga;
}

export function createInstance(type: HostType, props: BoxProps, Yoga: Yoga): Instance {
  // Single host type — 'flowtty-text' was removed; Text is sugar for Box.
  const node = Yoga.Node.create();
  const inst: Instance = { type: 'box', props, yogaNode: node, children: [] };
  applyProps(inst, props, Yoga);
  return inst;
}

export function createTextInstance(text: string, _Yoga: Yoga): TextInstance {
  return { type: 'text', text };
}

// Whether two props objects would configure the Yoga node the same way: the
// same keys with the same values, `children` aside — a child text or box reaches
// Yoga through appendChild / removeChild / commitTextUpdate, which re-measure.
function sameProps(a: BoxProps, b: BoxProps): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (k === 'children') { if (!(k in b)) return false; continue; }
    if (!Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

// How many boxes `applyProps` configured and how many it skipped since the
// counts were last taken — process-wide, for a frame's statistics
// (see docs/app.md, frame stats).
let appliedCount = 0;
let skippedCount = 0;

/** Read and reset the counts of boxes applied and skipped by `applyProps`. */
export function takeApplyCounts(): { applied: number; skipped: number } {
  const counts = { applied: appliedCount, skipped: skippedCount };
  appliedCount = 0;
  skippedCount = 0;
  return counts;
}

export function applyProps(inst: Instance, props: BoxProps, _Yoga: Yoga): void {
  const hadRuns = inst.props?.runs !== undefined;
  inst.props = props;
  // A re-render hands every box a new props object with, almost always, the
  // same values. Paint and the mouse controller read `inst.props`, so it is
  // replaced above; the forty-odd Yoga setters below run only when a value
  // changed — on a chat-shaped list they were most of a keystroke's cost.
  if (inst.applied !== undefined && sameProps(inst.applied, props)) { skippedCount += 1; return; }
  appliedCount += 1;
  inst.applied = props;
  const n = inst.yogaNode;

  // Size — number OR percentage string ('50%', '100%').
  if (typeof props.width === 'number') n.setWidth(props.width);
  else if (typeof props.width === 'string' && props.width.endsWith('%')) {
    n.setWidthPercent(parseFloat(props.width));
  } else n.setWidthAuto();

  if (typeof props.height === 'number') n.setHeight(props.height);
  else if (typeof props.height === 'string' && props.height.endsWith('%')) {
    n.setHeightPercent(parseFloat(props.height));
  } else n.setHeightAuto();

  n.setFlexDirection(
    props.flexDirection === 'row' ? FlexDirection.Row : FlexDirection.Column,
  );

  // Position type + edge offsets.
  // A scroll viewport is the containing block of its overlays (a scrollbar, a
  // sticky row): Yoga resolves an absolute child against the nearest non-static
  // ancestor, and with every box static that is the root — so an ancestor's
  // padding would shift the overlay out of the viewport and into its clip.
  const isViewport = props.scrollTop !== undefined || props.scrollBottom !== undefined || props.scrollLeft !== undefined;
  n.setPositionType(
    props.position === 'absolute' ? PositionType.Absolute
      : isViewport ? PositionType.Relative
        : PositionType.Static,
  );
  if (props.top !== undefined) n.setPosition(Edge.Top, props.top);
  if (props.left !== undefined) n.setPosition(Edge.Left, props.left);
  if (props.right !== undefined) n.setPosition(Edge.Right, props.right);
  if (props.bottom !== undefined) n.setPosition(Edge.Bottom, props.bottom);

  // Border edge reservation — Yoga subtracts these from content space.
  // Always set (including to 0 when border drops away) so prop changes re-render correctly.
  const borderWidth = props.border ? 1 : 0;
  n.setBorder(Edge.Top, borderWidth);
  n.setBorder(Edge.Right, borderWidth);
  n.setBorder(Edge.Bottom, borderWidth);
  n.setBorder(Edge.Left, borderWidth);

  // Padding edge reservation — per-edge ?? axis ?? all ?? 0.
  // Always set (including 0) so removing the prop re-renders correctly.
  const padTop    = props.paddingTop    ?? props.paddingY ?? props.padding ?? 0;
  const padRight  = props.paddingRight  ?? props.paddingX ?? props.padding ?? 0;
  const padBottom = props.paddingBottom ?? props.paddingY ?? props.padding ?? 0;
  const padLeft   = props.paddingLeft   ?? props.paddingX ?? props.padding ?? 0;
  n.setPadding(Edge.Top, padTop);
  n.setPadding(Edge.Right, padRight);
  n.setPadding(Edge.Bottom, padBottom);
  n.setPadding(Edge.Left, padLeft);

  // Margin edge reservation — per-edge ?? axis ?? all ?? 0.
  // Always set (including 0) so removing the prop re-renders correctly.
  const marTop    = props.marginTop    ?? props.marginY ?? props.margin ?? 0;
  const marRight  = props.marginRight  ?? props.marginX ?? props.margin ?? 0;
  const marBottom = props.marginBottom ?? props.marginY ?? props.margin ?? 0;
  const marLeft   = props.marginLeft   ?? props.marginX ?? props.margin ?? 0;
  n.setMargin(Edge.Top, marTop);
  n.setMargin(Edge.Right, marRight);
  n.setMargin(Edge.Bottom, marBottom);
  n.setMargin(Edge.Left, marLeft);

  // Gap between siblings — per-axis ?? shorthand ?? 0.
  // Always set so removing the prop re-renders correctly.
  const rGap = props.rowGap    ?? props.gap ?? 0;
  const cGap = props.columnGap ?? props.gap ?? 0;
  n.setGap(Gutter.Row, rGap);
  n.setGap(Gutter.Column, cGap);

  // Flex sizing — always set (including defaults) so removing the prop re-renders correctly.
  n.setFlexGrow(props.flexGrow ?? 0);
  n.setFlexShrink(props.flexShrink ?? 0);

  // flexBasis follows the width/height pattern: number → exact, '%' → percent, else auto.
  if (typeof props.flexBasis === 'number') {
    n.setFlexBasis(props.flexBasis);
  } else if (typeof props.flexBasis === 'string' && props.flexBasis.endsWith('%')) {
    n.setFlexBasisPercent(parseFloat(props.flexBasis));
  } else {
    n.setFlexBasisAuto();
  }

  // Min/max constraints — pass-through. Yoga's signatures accept number | '${number}%' | undefined
  // directly, so no manual branching is needed (different from width/height which support 'auto').
  n.setMinWidth(props.minWidth);
  n.setMaxWidth(props.maxWidth);
  n.setMinHeight(props.minHeight);
  n.setMaxHeight(props.maxHeight);
  n.setAspectRatio(props.aspectRatio);
  n.setDisplay(props.display === 'none' ? Display.None : Display.Flex);

  // flex-wrap → Yoga Wrap enum. Always set so removing the prop re-renders correctly.
  n.setFlexWrap(wrapMap(props.flexWrap));
  n.setAlignContent(acMap(props.alignContent));

  // Alignment.
  n.setJustifyContent(jcMap(props.justifyContent));
  n.setAlignItems(aiMap(props.alignItems));

  // Runs are text that arrives as a PROP, so nothing else re-measures the box
  // when they appear, change or go away (child text goes through appendChild /
  // commitTextUpdate).
  if (hadRuns || props.runs !== undefined) refreshMeasure(inst, _Yoga);
}

function wrapMap(v: BoxProps['flexWrap']): number {
  switch (v) {
    case 'wrap':         return Wrap.Wrap;
    case 'wrap-reverse': return Wrap.WrapReverse;
    default:             return Wrap.NoWrap;
  }
}

function jcMap(v: BoxProps['justifyContent']): number {
  switch (v) {
    case 'center': return Justify.Center;
    case 'flex-end': return Justify.FlexEnd;
    case 'space-between': return Justify.SpaceBetween;
    case 'space-around': return Justify.SpaceAround;
    case 'space-evenly': return Justify.SpaceEvenly;
    default: return Justify.FlexStart;
  }
}

function aiMap(v: BoxProps['alignItems']): number {
  switch (v) {
    case 'center': return Align.Center;
    case 'flex-end': return Align.FlexEnd;
    case 'flex-start': return Align.FlexStart;
    // Default 'stretch' (matches React Native; deviates from CSS flex-start).
    // Rationale: most TUI use cases want children to fill cross-axis (e.g. a
    // column dialog wants its TextInput/buttons to span the dialog width); CSS's
    // flex-start default forces content-sizing which causes percentage children
    // to collapse and onLayout-driven scroll to misreport viewport widths.
    default: return Align.Stretch;
  }
}

function acMap(v: BoxProps['alignContent']): number {
  switch (v) {
    case 'flex-end':      return Align.FlexEnd;
    case 'center':        return Align.Center;
    case 'space-between': return Align.SpaceBetween;
    case 'space-around':  return Align.SpaceAround;
    case 'space-evenly':  return Align.SpaceEvenly;
    case 'stretch':       return Align.Stretch;
    default:              return Align.FlexStart;
  }
}

export function measureText(text: string): { width: number; height: number } {
  const lines = text.split('\n');
  const width = lines.reduce((m, l) => Math.max(m, stringWidth(l)), 0);
  return { width, height: lines.length };
}

// The box's text: its runs joined, or else its direct text children joined.
export function ownText(inst: Instance): string {
  if (inst.props.runs !== undefined) return inst.props.runs.map((r) => r.text).join('');
  return inst.children
    .filter((c) => c.type === 'text')
    .map((c) => c.text)
    .join('');
}

// Install/clear a Yoga measure func: text-only boxes measure to their text.
export function refreshMeasure(inst: Instance, _Yoga: Yoga): void {
  const hasText = inst.props.runs !== undefined || inst.children.some((c) => c.type === 'text');
  const hasBox = inst.children.some((c) => c.type === 'box');
  // Text and child boxes in one box do not flow together: a box lays its children
  // out as flex items, and <Text> is a box, not an inline span — so the pieces
  // land on top of each other or in a column. Say so once, instead of leaving a
  // broken layout to be puzzled over.
  if (hasText && hasBox) {
    noteWarning(
      'flowtty: a box has both text and child boxes (e.g. <Text>a <Text bold>b</Text></Text>). '
      + '<Text> is a box, not an inline span, so they do not flow as one line. '
      + 'Use <Span> for styled pieces inside a <Text>, or put separate <Text>s in a <Box flexDirection="row">.',
    );
  }
  if (hasText && !hasBox) {
    const text = ownText(inst);
    const mode = (inst.props.wrap ?? 'none') as WrapMode;
    inst.yogaNode.setMeasureFunc((width, widthMode /*, _height, _heightMode */) => {
      // When parent imposes a width (Exactly or AtMost) and wrap mode is set,
      // run wrapText to compute the constrained dimensions; otherwise return
      // natural size (longest line × line count) so layout matches existing
      // M0/M1a/M1b/M1c behavior for unwrapped text.
      if (
        mode !== 'none' &&
        (widthMode === MeasureMode.Exactly || widthMode === MeasureMode.AtMost) &&
        Number.isFinite(width)
      ) {
        const cap = Math.max(0, Math.floor(width));
        const lines = wrapText(text, cap, mode);
        const longest = lines.reduce((m, l) => Math.max(m, stringWidth(l)), 0);
        return { width: longest, height: lines.length };
      }
      return measureText(text);
    });
    // yoga-layout 3.x WASM does not reliably mark the node dirty when
    // setMeasureFunc is called (e.g. on text updates). markDirty() forces
    // the next calculateLayout call to recompute rather than use stale cache.
    inst.yogaNode.markDirty();
  } else {
    inst.yogaNode.setMeasureFunc(null);
  }
}

// React re-orders keyed children by re-inserting a node that is still attached
// (appendChild for a move to the end, insertBefore otherwise) — no removeChild
// first. Take the child out of its current slot so the insert that follows is a
// move: Yoga aborts on inserting a node that already has an owner, and the
// children list would otherwise hold it twice. Unlike removeChild, the Yoga node
// is NOT freed — it is about to be re-attached.
function detachForMove(parent: Instance, child: Instance | TextInstance): void {
  const i = parent.children.indexOf(child);
  if (i < 0) return;
  parent.children.splice(i, 1);
  if (child.type === 'box') parent.yogaNode.removeChild(child.yogaNode);
}

export function appendChild(parent: Instance, child: Instance | TextInstance, Yoga: Yoga): void {
  detachForMove(parent, child);
  parent.children.push(child);
  if (child.type === 'box') {
    parent.yogaNode.setMeasureFunc(null); // Yoga forbids a measure func on a node with children
    parent.yogaNode.insertChild(child.yogaNode, parent.yogaNode.getChildCount());
  } else {
    child.parent = parent;
  }
  refreshMeasure(parent, Yoga);
}

export function removeChild(parent: Instance, child: Instance | TextInstance, Yoga: Yoga): void {
  const i = parent.children.indexOf(child);
  if (i >= 0) parent.children.splice(i, 1);
  if (child.type === 'box') {
    parent.yogaNode.removeChild(child.yogaNode);
    child.yogaNode.freeRecursive(); // free wasm node — required to avoid leaks
  } else {
    child.parent = undefined;
  }
  refreshMeasure(parent, Yoga);
}

export function insertBefore(
  parent: Instance,
  child: Instance | TextInstance,
  before: Instance | TextInstance,
  Yoga: Yoga,
): void {
  detachForMove(parent, child);
  const i = parent.children.indexOf(before);
  parent.children.splice(i < 0 ? parent.children.length : i, 0, child);
  if (child.type === 'box') {
    const boxIndex = parent.children.filter((c) => c.type === 'box').indexOf(child);
    parent.yogaNode.setMeasureFunc(null); // Yoga forbids a measure func on a node with children
    parent.yogaNode.insertChild(child.yogaNode, boxIndex);
  } else {
    child.parent = parent;
  }
  refreshMeasure(parent, Yoga);
}
