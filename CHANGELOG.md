# Changelog

All notable changes to the `@flowtty/*` packages. The five packages
(`@flowtty/core`, `@flowtty/react`, `@flowtty/tty-backend`,
`@flowtty/inline-tty-backend`, `@flowtty/compose`) share one version and are
released together.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
the project is still on `1.0.0-alpha`, so any release may change an API.

## 1.0.0-alpha.49 — 2026-12-25

### Added

- **`scrollLeft` — horizontal scroll in core.** `BoxProps.scrollLeft` is the x
  twin of `scrollTop`: a scroll viewport paints its flow children shifted left
  by that many columns, clipped to the content rect, while its border,
  background and text stay put; hit-testing and drag-selection shift with it.
  `ScrollMetrics` gains `contentWidth`, `viewportWidth`, `scrollLeft` and
  `maxScrollLeft`. `position="absolute"` overlays don't scroll on either axis.

- **`<Table horizontalScroll>` and `stickyFirstColumn`.** `horizontalScroll`
  keeps the columns' natural widths and scrolls instead of shrinking them with
  `…` (`scrollLeft`, `onScrollMetrics`); `stickyFirstColumn` pins column 0 at
  the left edge as an absolute overlay — its rules, header cell and selected
  bar included — while the rest of the grid slides under it. The sticky header
  of `scrollable` already existed. Pinned in `Table.spec.tsx`.

- **`<Sparkline>`** — a one-line chart: one block per value, eight heights
  (`▁▂▃▄▅▆▇█`), scaled to its own `min`..`max` unless given, `width` buckets a
  longer series keeping each bucket's peak, `color` inks it. A flat series
  sits mid-height (`▄`).

- **`<Chart>`** — a line chart on `<Canvas draw>`: axes and tick labels
  (`yLabel`, `xLabels`), the y domain (`min`/`max`) and the plot. The plot is a
  **braille** dot grid (2×4 dots per cell, 8× the cell resolution; `braille={false}`
  draws one `•` per cell), and consecutive samples are connected through every
  dot between them — a slope never leaves a gap. Sized from the content rect in
  `draw`: no `onLayout` round trip. One series's colour is drawn (one cell, one
  foreground). Backed by the new `brailleGrid` in `@flowtty/core` (`dot`,
  connected `line`, `lines`, `filled`), exported for other chart shapes.

- **`<Canvas>` and `onPaint` — draw a box cell by cell.** `BoxProps.onPaint` hands
  the box's content rect as a `PaintSurface` (`width`, `height`, `set`, `fill`,
  `text`, `get`), called on every paint after the box's own background, border
  and text and before its children. Writes are clipped to the rect and the
  inherited clip, a wide glyph never tears, and the `TextStyle` given is laid
  over the box's ink and ground. `<Canvas draw>` is the sugar. The primitive
  under non-text charts (a braille plot, a sparkline, a heat map).

- **`<Tabs>` — a tab bar and its panels.** `tabs` (`{ value, label }[]`) with a
  controlled `value` / `onChange`, drawn `│ a │ b │ c │` with the active tab
  inverse and bold (ratatui's `Tabs` look) and the `│` separators cyan bold
  while the bar has focus (dim when not) — the focus is visible. Children keyed by a tab's value are
  panels: only the active one shows, the rest stay mounted under
  `display="none"`. Focused: ←/→ (h/l) wrap, Home/End jump, a click picks.
  Pinned in `Tabs.spec.tsx`.

- **`display="none"` leaves focus and input too.** A subtree hidden under
  `display="none"` is no longer registered with the focus group (`useFocus`
  does not register there and reports it unfocused — Tab skips a hidden
  panel's fields, and a focused field that becomes hidden hands focus on),
  and its `useInput` handlers are muted like `<Box inert>`. Layout, paint and
  hit-testing already skipped it; state stays — hidden is not unmounted.
  Pinned in `Tabs.spec.tsx`.

- **`PALETTE` — the default colours, in one table.** `success`, `error`,
  `warning`, `info`, `accent`, `secondary`, `link`, `linkOnDark`, `focus`,
  `highlight`, `diffAddBg` / `diffRemoveBg` and the field band's `fieldBg` /
  `fieldFg` / `fieldFaded`, exported from `@flowtty/react`. Every component
  default comes from it now: `TaskList`, `Checkbox` / `checkboxMarker`,
  `Select`, `ListRow`, `Link`, `TextInput`, `TextArea`, `Shimmer`, and the whole
  Markdown prose and syntax palettes. The values are unchanged (except the link
  ink below), so no output moves; a caller's own prop still wins over the
  default.

- **`<ProgressBar styles>` — one style map for every part.** `filled`, `empty`,
  `percent` (the appended readout), each a `TextStyle` (`color`,
  `backgroundColor`, `bold`, `dim`, `underline`, `inverse`, `strikethrough`,
  `link`) or a bare colour (≡ its `color`). A role left out keeps its default:
  the empty cells are dim, the rest take the surrounding ink. `TextStyle` is new
  in `@flowtty/core` (and re-exported from `@flowtty/react`) — `TextRun` without
  `text`.

### Changed

- **One focus look: `PALETTE.focus` (cyan) + bold.** `<Button>` and `<Menu>` no
  longer draw focus as `inverse` + bold; focused they take the cyan bold the
  other components already use (Checkbox's marker, Select's arrow, the list
  cursor, the Tabs separators). `inverse` now means "chosen" only — a selected
  Table row, the active Tabs tab, an open Select popup. Docs updated (input.md,
  writing-a-component.md).

- **Link ink follows the terminal scheme.** `<Link>` and the link labels of
  `<Markdown>` no longer default to plain ANSI `blue`, which reads at about 2:1
  on a dark theme. They take `linkInk(scheme)`: `blue` on a light terminal,
  `blueBright` on a dark one. On `unknown` `<Link>` leaves the ink to the
  surrounding text (underline and OSC 8 still mark the link), while a Markdown
  link label keeps its static default `blue`. `PALETTE` gains `linkOnDark`;
  `linkInk` is exported. An explicit `color` / `proseColors.link` still wins.

- **`<ProgressBar>` colour moved into `styles`.** `color` and `emptyColor` are
  removed — write `styles={{ filled: 'cyan', empty: '#444444' }}`; the percent
  readout, previously uncolourable, takes `styles.percent`. The default output
  is unchanged; `char`, `emptyChar`, `width`, `total`, `showPercent` are
  untouched.

## 1.0.0-alpha.48 — 2026-12-11

### Added

- **`RenderHandle.flushSync(fn)` — the synchronous half of a key's contract,
  outside the tree.** A `useInput` handler's state updates land before the
  dispatch returns and only the repaint defers; with this hatch code outside
  React that acts alongside key delivery — a host layer claiming keys around
  a composing layer's routing, wrapping the backend's `onKey` — runs its
  callbacks and gets the same guarantee: no Scheduler-late state, no stale
  frame. Returns what `fn` returned. Pinned in `flushSync.spec.tsx`.
- **`DialogHost` says how many dialogs are open.** `onOpenCountChange` reports
  the stack's size whenever it changes — never at mount with none open. A
  layer outside the tree can then keep its global key handling out from under
  someone else's popup. Pinned in `DialogHost.spec.tsx`.

## 1.0.0-alpha.47 — 2026-12-08

### Fixed

- **A termination signal restores the terminal before the tree unwinds.**
  `unmount()` writes the backend's restore (alt screen, cursor, mouse
  reporting, bracketed paste, kitty keyboard protocol) before the React
  tree's cleanups run — the order the error path already had. The cleanups of
  a host that shuts processes down on exit can run for a while, and SIGKILL
  cannot be handled in process at all, so the restore is written first: a
  supervisor that force-kills a busy teardown no longer leaves the terminal on
  the alt screen with mouse reporting and the kitty keyboard protocol on.
  `waitUntilExit()` still resolves once the app is gone and the terminal is
  restored. Pinned in `signals.spec.tsx` and `exit.spec.tsx`.

## 1.0.0-alpha.46 — 2026-12-05

### Added

- **The scrollbar's look is a prop.** `scrollbar` on `<ScrollBox>` and
  `<ScrollList>` takes a look object next to `true` — the thumb and track
  glyphs (`thumb`, `track`) and each one's brightness (`thumbDim`, `trackDim`).
  A glyph is clipped to its first grapheme and painted only when it fills
  exactly one cell; otherwise the default glyph is used.

### Changed

- **The default scrollbar thumb is dimmed,** matching its track. The bar as
  shipped was a bright `█` over a dim `│`, which read heavier than the content
  it serves.

### Notes

- **The dimming is a visual change for existing apps.** Content that was tuned
  to stand out against the old bright thumb may now carry more emphasis than
  intended; `scrollbar={{ thumbDim: false }}` brings the bright thumb back with
  nothing else changed.

## 1.0.0-alpha.45 — 2026-12-05

### Fixed

- **One handler's release never retires another's input stream.** The key-source
  cleanup in `@flowtty/react` now retires the backend subscription only when the
  release actually removed its own handler: a repeated or stale release can no
  longer strand a live listener with no stream behind it. Pinned in
  `multiRootInput.spec.tsx`, whose first case also keeps the
  two-roots-one-backend contract honest.

### Changed

- **Quitting a composed app is the host's job — now written down.**
  `useApp().exit()` is per root: on a composed screen it tears down one root's
  region while every other root keeps running — a leaf's "I am done", but the
  wrong shape for quit. docs/composing.md points multi-root apps at one
  host-level quit path (a quit promise beside the composer, then unmount every
  root and dispose the composer and the outer backend).

### Notes

- **If input seems broken under `@flowtty/compose`, look for two copies of
  `react` first.** A consumer that links `@flowtty/react` from one store while
  its own `react` resolves elsewhere gets two instances — symptoms that look
  exactly like broken multi-root input (a root's keys going missing). With one
  `react`, two roots on one backend hear keys fine — on this release and on
  `alpha.44` alike.

## 1.0.0-alpha.44 — 2026-12-04

### Added

- **Portal frames layer over their target's frame.** A surface that hosts its
  own render root and is also a `<Portal>` target now composes a stack: the
  root's frame at the bottom, one frame per portal above it in draw order, and
  the rows each frame actually inked decide what a click belongs to. On a
  portal's cells the click reaches the tree that drew those pixels — in that
  tree's own frame coordinates — elsewhere it reaches the surface's root as
  before. A portal that unmounts takes its frame with it. A target without the
  new optional `attachLayer` is a single painter, unchanged. See
  docs/composing.md.

### Fixed

- **Hover is handed off with the pointer.** One composed tree holds the pointer
  at a time: a hover-move reaching another tree tells the previous one
  `mouseleave` first, and a claim that makes the hover's holder inert pays that
  leave itself — a stale hover highlight can no longer outlive the tree it is
  on. A press, wheel or drag does not move the hover; only a hover-move does.
- **A moved fit region re-settles at its new caps.** `move()` on a `fit`
  region re-runs the measure/settle cycle against the room at its new origin:
  moved against the edge, the region shrinks to what fits there instead of
  keeping its old width. A terminal resize now also shrinks a `rect` region to
  the remainder (it keeps the smaller size when the terminal grows back).

## 1.0.0-alpha.43 — 2026-12-04

### Added

- **`@flowtty/compose` runs several render roots on one screen.** A composing
  layer wraps an outer `Backend` and hands each root a `Surface` — itself a
  `Backend`, so `render()` and every component and hook work unchanged — placed
  in a region of one screen. Base regions form one band; `overlay()` inserts a
  layer just above the entry that opened it, optionally claiming the keyboard and
  dimming what is below with a scrim. Input keeps two independent axes: keys
  follow the topmost claim (or the focused surface), and pointer events go to the
  topmost region under the cursor, mapped into its coordinates. Everything below
  a claim is inert because the composer withholds delivery — quiet below a claim,
  with no tree mutated — and a pointer on the claim's backdrop reaches it as a
  `backdrop` event. One tab ring crosses regions, a claim confines it, and the
  break-glass chord releases a claim that would trap the terminal. The composer
  also owns one selection over the composed buffer: `captureScopes` confines a
  drag to a scope across region edges, what is painted is what is copied, and a
  finished drag writes through the outer backend's clipboard and fires `onCopy`
  once per gesture (`onError` reports a composer callback that throws).
  `composeBuffers` and `routePointer` are exported for hosts that need the same
  rules. See docs/composing.md.

- **`<Portal>` and `PortalTarget`.** A subtree lays out against `target.size()`
  in its own Yoga root and paints into `target.draw(...)` instead of the opener's
  frame, while state, context, `useInput` and error boundaries stay in the tree
  that opened it. Without a target — and under `renderToString`, which has no
  second surface — the children render in place with the same bytes.
  `PortalTarget` is the three-method structural seam in `@flowtty/core/host`;
  `@flowtty/react` never imports the composer.

- **`FocusGroup.loopFocus`.** Set `false` on a tree's outermost group and Tab at
  its edge is left unconsumed, so a composing layer can advance its ring to the
  next region. Inside the group Tab still moves and is consumed. The default is
  `true`, the existing wrapping behaviour.

- **Two optional backend hooks: `attachRenderer` and `captureScopes`.**
  `attachRenderer` is an ownership signal — a render root attached, and the
  returned function releases it — not a subscription; a composing layer uses it
  to know whose tree owns content painted into a surface. `captureScopes` is
  called after each paint with the selection geometry the tree drew, in frame
  coordinates, so one selection can run over the composed screen. Ordinary
  backends omit both and never see either call.

- **A `--compose` release mode.** `npm run release:publish -- --compose`
  publishes the `*-compose` fallback line: every published name and every
  internal `@flowtty/*` dependency gains the suffix (names already ending in
  `-compose` keep theirs), in lockstep with the normal alpha line. `--dry-run`
  prints the name/version map and writes nothing. Never publish both lines at
  one version — `@flowtty/compose` is unsuffixed in both.

- **`TestBackend.resize()`.** A test stands in for the terminal being resized:
  `size()` reports the new dimensions and then the `onResize` subscribers run,
  so `useTerminalSize()` re-renders and a composing scene reflows as they would
  under a real window resize. Resizing to the size it already has tells no one.

- **A surface reports its keyboard focus.** `Backend.isFocused()` and
  `Backend.onFocusChange()` let a composing layer tell a tree that the keyboard
  left it: inside the tree `useFocus()` — and therefore every component's
  focused look — follows the surface, and `useSurfaceFocus()` gives chrome the
  same answer (the simulator tints its active zone's title). Ordinary backends
  omit both and never see a call.

## 1.0.0-alpha.42 — 2026-11-27

### Added

- **Markdown prose takes the caller's colours.** `MarkdownOptions.proseColors`
  (and the same prop on `<Markdown>`) sets the ink of heading levels, inline
  `code`, link labels, list markers and the blockquote bar — the colours that
  were fixed named palette colours, so a dark `blue` heading vanished on a dark
  ground the app paints itself. Same shape and merge rules as `tokenColors`: a
  bare colour or a partial style per role, a role or field left out keeps the
  default. A heading stays bold. `highlightMarkdownSource` takes it too. With no
  overrides the output is unchanged. Types: `MarkdownProseColors`,
  `MarkdownProseStyle`, `MarkdownProseRole`.

- **`<ProgressBar emptyColor>`** inks the empty cells. Unset, they stay dim in the
  surrounding ink as before — the terminal's own foreground when nothing above
  sets one, which disappears on a light ground in a dark terminal.

### Fixed

- **`<Markdown diffBackground={false}>` is honoured.** The component accepted the
  prop but never passed it to the layout, so the diff bands stayed on;
  `layoutMarkdown` itself was not affected.

## 1.0.0-alpha.41 — 2026-11-24

### Fixed

- **A diff row's band stays off its run.** `highlightDiff` laid the palette's
  whole style on the row's segment, so an overridden `background` was on the
  run — where a layout never reads it and a consumer of `CodeLine` should not
  find it. A run now carries the ink alone (`inkOf`), as the builder's runs
  already did.

- **A field left `undefined` in a partial token style keeps the default.**
  `{ added: { color: maybeUndefined, background: … } }` used to erase the
  default ink; a field left out is now the field left alone, at every level.
  A whole token left `undefined` is still "no override".

## 1.0.0-alpha.40 — 2026-11-24

### Added

- **A fenced block's colours are the caller's to set.** `MarkdownOptions.tokenColors`
  (and the same prop on `<Markdown>`) takes a partial map of token → style or colour,
  merged over the defaults and resolved once per block, so a row's ink is settled
  before neighbouring runs merge. A diff's row bands follow the palette when it names
  a `background`; `diffBackground: false` still removes them all. The same palette
  reaches `layoutMarkdown`, `layoutMarkdownDetailed`, `<Markdown>` and
  `highlightMarkdownSource`. With no overrides the output is unchanged.

## 1.0.0-alpha.39 — 2026-11-22

### Fixed

- **The field keeps its typed spaces where the printed rows trim them.** The
  word wrap of `1.0.0-alpha.38` cut a typed indent away (`  npm test` showed as
  `npm test`) and swallowed a line of only spaces. The printed output is
  unchanged — its rows stay `asPainted` (line-outer spaces trimmed, a line of
  only separators collapsed, NBSP content) — while the field's rows are its
  own literal laying-out now: every row is a contiguous slice of the value with
  its `start` true to the source, so the indent is drawn, a spaces-only line
  has its row, and a copy that joins rows with the gaps between them rejoins
  the line exactly as typed.

## 1.0.0-alpha.38 — 2026-11-22

### Fixed

- **A text field wraps at words.** The field's rows broke mid-word and only the
  printed output broke at spaces, so what was typed read as puzzle cuts until it
  was sent. `inputRows` now breaks a line exactly where `wrapTextLines` prints
  it — one algorithm for both — while a word wider than the field still
  hard-breaks at clusters and a wide cluster is never split. The caret rules are
  unchanged (a wrap opens the next row at column 0; a caret past the last row's
  end gets a row of its own), and `inputRows`/`caretPosition`/`rowIndexAt` keep
  their signatures.

## 1.0.0-alpha.37 — 2026-09-28

### Fixed

- **A focused field no longer pins its scroll box.** Since alpha.36 a
  `ScrollBox` holding the focused field snapped back to it on every wheel
  step, and a bottom-anchored box jumped to its first field at mount: the
  reveal ran whenever the field's rect moved, and a scroll moves every rect.
  The box now reveals a field when the user moves focus onto it — Tab or a
  click — and while it grows; the focus the group places itself (the
  auto-focused first field, the neighbour after an unmount) moves nothing.
  See docs/input.md (focus + Button).

## 1.0.0-alpha.36 — 2026-09-28

### Added

- **Focus stays in view.** `useFocus()` returns an `onLayout` for the
  component's own box; the built-in fields and `Button` put it there. The
  nearest `<ScrollBox>` scrolls the least it can to show the focused
  component whole when it takes focus, and again while focused if it moves
  or grows; a component taller than the viewport shows its top. Tab into a
  form inside a `ScrollBox` no longer lands on a field the user cannot see.
  Outside a `FocusGroup` nothing is revealed. See docs/input.md (focus +
  Button).

- **The kitty keyboard protocol, first flag.** `TtyBackend` pushes
  *disambiguate escape codes* onto the terminal's mode stack once keys are
  read, and pops it before the alt screen goes — on unmount, `suspend()`,
  Ctrl+C, a signal, an uncaught error. Shift+Enter is `return` + `shift`
  rather than plain Enter, so `<TextArea>` breaks the line on it and submits
  on Enter in every terminal that has the protocol; Ctrl+I, Ctrl+M and Ctrl+[
  are the letters, not Tab, Enter and Escape; Escape arrives at once instead
  of after the wait a bare `ESC` byte gets; the keypad is named after the
  main keys, F1, F2 and F4 are read in the bare `CSI P` / `Q` / `S` form the
  protocol sends them in, and a private-use key with no name (`csi-u-57358`)
  is never printable. A terminal without the protocol ignores the request and is read
  as before. `InlineTtyBackend` asks for the same flag on the main screen.
  `{ kittyKeyboard: false }`, on either backend, never asks. See
  docs/input.md (the kitty keyboard protocol).

## 1.0.0-alpha.35 — 2026-09-28

### Changed

- **A wheel flick is one key.** `TtyBackend` collapses a run of identical
  wheel reports in one read — same direction, cell and modifiers, nothing
  else in between — into one `wheelup` / `wheeldown` key whose new `count`
  is the run length (a lone notch has 1). One render per flick instead of
  one per notch: on the chat-shaped bench a chunk of 30 notches goes from 30
  renders and 30 ms to one render and 15 ms before the next frame.
  `ScrollBox` scrolls `wheelStep × count` and the `Select` popup moves its
  cursor by `count`, so nothing changes for them. An app that counts
  notches through `useInput` now sees fewer keys and adds `key.count ?? 1`.
  `TestBackend.wheel(direction, x, y, count)` takes the count. See
  docs/input.md (the wheel).

## 1.0.0-alpha.34 — 2026-09-28

### Added

- **`render(…, { onFrame })`**: called after every painted frame with what it
  cost — React commits since the previous frame, boxes whose layout props were
  re-applied or skipped, and the layout, paint and draw times. Nothing is
  measured without it. `FrameStats` is exported; `takeApplyCounts()` in
  `@flowtty/core/host` is the counter behind `applied` / `skipped`. See
  docs/app.md (frame stats).

### Fixed

- `TtyBackend` compares cell styles field by field instead of serializing
  both to JSON — once per cell of every frame in the diff, and once per
  emitted cell for the pen. Same bytes out, no allocation per compare.
- **A re-render no longer re-applies every Yoga prop of every box it
  touches.** `applyProps` compares the new props with the ones the Yoga node
  was last configured from and runs the setters only when a value changed
  (`children` aside — those reach Yoga through the child operations, which
  re-measure). On a chat-shaped `ScrollList` of 3000 rows the React part of a
  keystroke or a wheel step drops from about 5 ms to about 1 ms, and a chunk
  of 30 wheel steps from 165 ms to 30 ms to the next frame — which is what
  made a flick fall behind and typing stutter. `Instance` (adapter-facing,
  `@flowtty/core/host`) gains `applied`, the props last applied.

## 1.0.0-alpha.33 — 2026-09-28

### Added

- **A hover look for the built-in components.** With the backend's `mouse:
  { hover: true }`, the thing under the pointer is underlined — a look no
  focus state uses, so the two read apart and both show when they coincide:
  `Button` its `[ label ]`, `Checkbox` its label (the marker with no label),
  `ListSelect`, `ListMultiSelect` and the `Select` popup the row's label,
  `Table` with `onRowClick` the row's cells, the closed `Select` its value.
  `TextInput`, `TextArea` and `ScrollList` rows show nothing. A list row's
  hover is its own state: a move re-renders the row left and the row entered,
  nothing else. See docs/input.md (clicks and hover).

## 1.0.0-alpha.32 — 2026-09-28

### Added

- **Clicks and hover from the committed frame.** `onClick` on any box (the
  box painted on top wins, the nearest handler up from it gets the click,
  the press and release are withheld from `useInput`), `onHoverChange` and
  `useHover()` (a component re-renders only when the pointer enters or leaves
  its box), delivered by a `MouseController` in `@flowtty/core/host` next to
  the selection controller. A box under `inert` or under an open dialog gets
  neither. `render(…, { mouse: false })` turns it off. See docs/input.md
  (clicks and hover).
- `TtyBackend` `mouse: { hover: true }`: any-event tracking; motion with no
  button held arrives as `mousemove`, coalesced to one per cell and at most
  one per ~16 ms; a focus-out arrives as `mouseleave`. `TestBackend.mouse`
  takes `'move'` and `'leave'`.
- A click picks the row: `ListSelect` moves its highlight (`onChange`, never
  `onSubmit`), `ListMultiSelect` toggles, `Table` and `ScrollList` report
  `onRowClick(index, key)`, the `Select` popup picks and closes (toggles and
  stays open with `multiple`).
- `Menu` takes the mouse: a click on a bar item engages and opens its panel
  (the open one closes, another switches), a click on a panel item does what
  Enter does, a press anywhere else while engaged collapses and disengages
  and is consumed. Keyboard behaviour unchanged.

### Changed

- `Button`, `Checkbox`, `TextInput`, `TextArea`, `ListSelect`, `ListMultiSelect`
  and the `Select` field detect their click through `onClick` on their own
  box instead of `useClick` over an `onLayout` rect. Same behaviour on its
  own; inside a row with `onRowClick` such a component now takes its click
  where before the row took it. `useClick` stays exported for a hit area that
  is not a box of its own.

### Fixed

- A stdin chunk that ended exactly on the `ESC` of a mouse report or an
  arrow key delivered an Escape key, and the rest of the sequence as typed
  text (`[<65;3;4M` in a field while scrolling). `TtyBackend` now holds a
  trailing `ESC` for 30 ms: more bytes complete the sequence, silence makes
  it the Escape key.

## 1.0.0-alpha.31 — 2026-09-25

### Changed

- **Wide glyphs occupy two grid cells.** A CJK ideograph or an emoji takes the
  two columns it takes on screen: paint reserves the second cell, the backends
  no longer back the cursor up over it, and nothing overlaps its right half.
  Every width in the library — layout, `wrapText`, `<TextInput>` /
  `<TextArea>`, `<Table>`, markdown tables and code blocks, `<Menu>` — is
  measured in display columns. See docs/terminal.md (display width).
- **`Cell.char` is a grapheme cluster, or `''` for the second column of a wide
  one.** A backend writes the lead and skips the `''` cell. Backends built on
  the old one-cell-per-code-point grid must adopt this (docs/writing-a-backend.md).
- **`stringWidth` measures grapheme clusters**: a flag, an emoji with a skin
  tone and a ZWJ sequence are 2, not the sum of their parts; a control
  character counts the column paint gives it (1).
- The editor (`<TextInput>`, `<TextArea>`) moves and deletes by grapheme
  cluster, so a caret never lands inside a flag or a decomposed accent.
- DEL and C1 control characters in text are painted as a space, like C0.

### Added

- `graphemes`, `clusterWidth`, `fitClusters`, `prevGrapheme`, `nextGrapheme`
  from `@flowtty/core` and `@flowtty/react`.
- A width policy, `setWidthPolicy` / `widthPolicy` (`'cluster'` or
  `'codepoint'`): macOS Terminal.app measures per code point, so on it a
  skin-tone emoji is two cells of two columns, a ZWJ one more for the joiner,
  and a VS16 sequence one column, instead of a row that wraps. `TtyBackend` and `InlineTtyBackend`
  detect it (`widths: 'auto'`, `TERM_PROGRAM=Apple_Terminal` outside tmux /
  herdr) and take `widths` / `env` options to override;
  `detectWidthPolicy(env)` is exported from `@flowtty/tty-backend`. See
  docs/terminal.md (display width).

## 1.0.0-alpha.30 — 2026-09-24

### Added

- `useInput(handler, { fallback: true })`: the fallback phase — a handler that
  hears a key only when no capture and no ordinary handler consumed it, where
  an app's global keymap belongs. Fallbacks hear a key in mount order among
  themselves and are muted with their subtree. See docs/input.md (keys and
  useInput).

## 1.0.0-alpha.29 — 2026-09-24

### Fixed

- `TextInput` in a row laid out at the width of its own text and then
  windowed the text to that width, so nothing typed ever showed; with
  `frame="none"` it collapsed to nothing. A field sized to its content now
  grows with its text instead of scrolling; `width`, `flexGrow` and
  `flexShrink` pass through, so a row can pin it or give it a share. See
  docs/components.md (TextInput).

## 1.0.0-alpha.28 — 2026-09-24

### Added

- `useInput(handler, { capture: true })`: the capture phase — a handler that
  hears every key before the ordinary ones, whatever was mounted when, and can
  consume it; muted with its subtree like the rest. For an app's own chords.
  See docs/input.md (keys and useInput).

### Fixed

- The delivery order did not survive a dialog or an `inert` box: `DialogHost`
  and `<Box inert>` muted a subtree by swapping its input source, which made
  every handler under it resubscribe at the end of the queue, behind the
  handlers above — after the first dialog a root handler heard every key
  before every field. Muting is now a check at delivery on a source that lives
  as long as the subtree; nobody moves.

## 1.0.0-alpha.27 — 2026-09-24

### Fixed

- The control bytes 0x00 and 0x1C–0x1F (Ctrl+@, Ctrl+\, Ctrl+], Ctrl+^,
  Ctrl+_) arrived as printable keys, so a focused list took Ctrl+] as a
  filter character and consumed it. The parser names them like the other
  chords, and `isPrintable(key)` — new in `@flowtty/core` — is what a field
  types and a filter accepts: never a control character, whatever a backend
  sends. See docs/input.md (paste and the mouse, key names).

## 1.0.0-alpha.26 — 2026-09-24

### Added

- A click focuses a field: `TextInput`, `TextArea`, `ListSelect`,
  `ListMultiSelect`, `Select`, `Checkbox` and `Button` take focus on a mouse
  click inside them; `Button` presses on one. `FocusGroup` gains `focus(id)`,
  `useFocus()` returns `focus()`, and `useClick(rectRef, onClick)` — a press
  and a release on an `onLayout` rect, a drag cancels — is public for any
  clickable component. See docs/input.md (Focus + Button).
- `TextInput frame`: `field` (default, the band), `none` (bare text sized to
  its content, for a filter bar) or `border` — the same three `Select` has.
  See docs/components.md (TextInput).

### Changed

- The built-in components consume the keys they act on: a focused field, a
  list, a button, a scroll box, a menu and `FocusGroup` return `true` for a
  key they used, so a root `useInput` handler no longer sees it — typing `q`
  into a field no longer quits an app that binds `q`. Keys a component ignores
  still fall through. `useInput` stays subscribed while `isActive` is false
  and mutes on delivery, so focus no longer moves a handler in the delivery
  order. See docs/input.md (keys and useInput).

## 1.0.0-alpha.25 — 2026-09-24

### Added

- `<Checkbox>`: one yes / no with a `mixed` state, focusable; Space or a click
  toggles (`mixed` goes to `true`), Enter is left to the form. `frame` picks
  `[ ]` / `[x]` / `[-]` or the glyphs `☐` / `☑` / `⊟`. The multi lists take
  `checkboxFrame` to draw their rows with the same markers, and Markdown's task
  lists draw the same glyphs — one helper, `checkboxMarker`, for all of them.
  See docs/components.md (Checkbox).
- The TTY backends take the console over while they own the screen, so a
  `console.log` / `warn` / `error` — React's warnings included — no longer
  lands in the frame: `TtyBackend` prints the lines once the alternate screen
  is gone, `InlineTtyBackend` at once above the live region. On when the output
  is a terminal; `captureConsole` overrides, `onConsole` hands the app each
  line. See docs/terminal.md (console output).

## 1.0.0-alpha.24 — 2026-09-24

### Added

- `<Select>`: a dropdown. A one-line field showing the chosen value and `▾`
  that opens a popup under it (or above, when there is no room) to choose
  from — typing filters, ↑/↓ and the wheel move, Enter picks, Escape closes;
  `multiple` for any number with Space toggling and `onAddNew`; `frame` picks
  the field's look (`field`, `none`, `border`). The popup is a floating dialog,
  so a `<DialogHost>` is required. See docs/components.md (Select, Choosing).
- `openDialog(el, { floating: true, anchor, height })` pins a floating dialog
  to a rect — under it, or above when it does not fit — instead of centring
  it. See docs/app.md (DialogHost).
- docs/components.md (Choosing): which of `Select`, `ListSelect`,
  `ListMultiSelect` and `Menu` to reach for, and the vocabulary they share;
  `Menu` has a section of its own now.

### Changed

- The inline lists are `ListSelect` and `ListMultiSelect`; `Select` is the
  dropdown. No aliases: an app using the old `Select` / `MultiSelect` renames
  its imports.

## 1.0.0-alpha.23 — 2026-09-24

### Added

- `useApp().suspend(fn)` and `handle.suspend(fn)`: hand the terminal to another
  program — `$EDITOR`, a pager, `git commit` — for the duration of `fn`, and
  take it back with a full repaint and the component state intact. Backed by a
  new optional `suspend()` / `resume()` on `Backend`, implemented by both TTY
  backends and recorded by `TestBackend`. See docs/app.md (handing the terminal
  over).
- Ctrl+Z suspends the process: the TTY backends hand the terminal back, stop
  with `SIGTSTP`, and take it again on `fg`. `suspendKey: false` delivers Ctrl+Z
  as a key instead. A `SIGCONT` after a stop the app never asked for repaints
  too.
- A `useInput` handler that returns `true` consumes the key: later subscribers
  do not see it, and the backend skips its default for it — Ctrl+C / Ctrl+D no
  longer exit and Ctrl+Z no longer suspends when a handler took them. Keys are
  delivered in subscription order (children before parents on mount). Backend
  `onKey` handlers may return a value; `TestBackend.press()` returns whether
  the key was consumed. See docs/input.md (keys and useInput).
- Double-click selects the word under the pointer and triple-click the line —
  a soft-wrapped paragraph as one — through the same copy-on-select path as a
  drag, bounded by `selectionScope` and `selectable={false}`. The TTY backend
  counts presses (`createClickCounter`) and puts the count on the `mousedown`
  key as `Key.clicks`; `TestBackend.mouse()` takes `{ clicks }`. See
  docs/input.md (selection).
- Selection from code: `select(anchor, head)`, `selectWord(x, y)`,
  `selectLine(x, y)` and `clearSelection()` on `useApp()` and on the render
  handle, in frame cells, with `onCopy` fired as `source: 'api'`. See
  docs/app.md (selecting from code).

### Changed

- Ctrl+C, Ctrl+D and Ctrl+Z now reach `useInput` handlers before the backend
  acts on them; a handler that returns nothing changes nothing.

## 1.0.0-alpha.22 — 2026-09-23

### Fixed

- `<ScrollList>` re-rendered its whole window — the viewport plus the overscan
  on each side — on every scroll step, because the window was recomputed
  exactly around the viewport and so moved with every row. The window's edges
  now snap to a grid half the overscan wide: a small step keeps the window and
  re-renders nothing, and the cost of a step no longer grows with how rich the
  rows are. See docs/layout.md (ScrollList).
- `<ScrollBox scrollbar>` painted two frames per scroll step: the paint's
  metrics moved the thumb in a second render. The step now sets the metrics
  it will produce, so the thumb moves in the same frame as the rows.

## 1.0.0-alpha.21 — 2026-09-22

### Added

- `<Shimmer>`: a running label that does not blink — a bright band travels
  along the text while something is in flight, in one colour or a gradient
  of the app's accent colours, and stops as a still frame when `running` is
  false. See docs/components.md (Shimmer).

## 1.0.0-alpha.20 — 2026-09-22

### Fixed

- `<ScrollList>`: a soft-wrapped paragraph inside a row copies as one line
  again. The row box was a one-row clip, and a continuation mark is dropped
  when the row below lies outside its clip — so under the list every wrapped
  row came back as several lines. The row box now fixes the height without
  clipping.

## 1.0.0-alpha.19 — 2026-09-22

### Added

- `<ScrollList>`: a `<ScrollBox>` for long lists of equal-height rows that
  renders only the rows near the viewport, so a keystroke over a 400-message
  chat costs what a short one does. It takes `items`, `renderItem`, `keyOf`,
  `rowHeight` and `overscan` on top of every `<ScrollBox>` prop — anchoring,
  paging, the wheel, the scrollbar, overlays and the `ref` handle all carry
  over. See docs/layout.md (ScrollList).

## 1.0.0-alpha.18 — 2026-09-22

### Fixed

- Drag-selection stays readable over text that carries a color of its own. A
  selected cell used to move its `fg` into `bg` under `inverse`, which put the
  glyph in its own color on a band of the terminal's default foreground; once a
  box's `color` reached every descendant, an app whose ink sat near that
  foreground saw the selected text vanish into the band. A selected cell now
  keeps its `fg` and `bg` as they are and lets `inverse` swap them, so the band
  is the text's own color and the glyph its own background — a pair that
  contrasts on either theme.

## 1.0.0-alpha.17 — 2026-09-22

### Added

- The app can follow the terminal's light or dark scheme. `useColorScheme()`
  returns `{ scheme: 'light' | 'dark' | 'unknown', background? }` and re-renders
  when the terminal switches; `useApp().colorScheme` and the render handle give
  the same answer as of now. The TTY backends ask for the background with OSC 11
  once keys are read, listen for a change through DEC mode 2031 where the
  terminal announces one, and ask again on every focus-in where it does not; the
  replies never reach a key handler. `colorScheme: false` turns it off.
  `TestBackend.setColorScheme()` stands in for the terminal in a test.

## 1.0.0-alpha.16 — 2026-09-22

### Added

- A box's `color` reaches every descendant that sets none of its own, the way
  `backgroundColor` already did: text, `<Span>` runs and border glyphs inside a
  `<Box color="white">` paint white unless they say otherwise. `color: 'default'`
  resets a subtree to the terminal's own foreground. A panel that paints a dark
  background can now set its text color once and stay readable on a light
  terminal theme.
- A border with no `borderColor` takes the box's effective text color, so a
  colored panel keeps its frame visible; `borderColor: 'default'` keeps the
  terminal foreground.

## 1.0.0-alpha.15 — 2026-09-21

### Added

- Mouse selection with copy-on-select: drag over the drawn frame to select,
  release to copy. Selection scopes per pane, `selectable={false}` to keep
  chrome out of it, soft-wrapped paragraphs pasted back as one line.
  `useApp().copy()` and the `copy` backend capability (OSC 52) with an `onCopy`
  fallback signal; `TestBackend` records clipboard writes and drives the mouse.

## 1.0.0-alpha.14 — 2026-09-21

### Added

- `useApp().bell()` and `useApp().notify()` to get attention from another
  window; `TestBackend` records both.
- Markdown code blocks: a highlighter for 25 languages, diff blocks, and a quiet
  fence for plain output.

## 1.0.0-alpha.13 — 2026-09-21

### Added

- `<Span>` for styled runs inside a `<Text>`: pieces of one paragraph that wrap
  together and carry their style across a line break.
- `FinalFrameBackend`, `renderToString` and `NotInteractiveError`: one-shot
  output on a surface as tall as its content.
- `CONTRIBUTING.md`, "writing a component" and "writing a backend" pages, and
  documentation of the input components.
- The TTY backend brings 24-bit colors down to what the terminal can show.
- A dev warning when a `<Text>` mixes text with child boxes.

### Fixed

- `Select` sends `j` and `k` to the filter instead of navigating.

## 1.0.0-alpha.12 — 2026-09-21

### Added

- The TTY backend honors `NO_COLOR` and `FORCE_COLOR`.
- The README became a landing page; the reference moved to `docs/`.

### Fixed

- The terminal is restored on SIGTERM, SIGHUP and SIGINT.
- Backends no longer write control sequences into a stdout that is not a terminal.
- The selected `Table` row no longer highlights the outer borders.

## 1.0.0-alpha.11 — 2026-09-21

### Added

- A dimming backdrop: `<Box backdrop="dim">` and `<DialogHost backdrop>`.
- A self-playing showcase in the examples, recorded as an asciicast and a GIF by
  the same script that tests it.

### Fixed

- `Select` and `MultiSelect` show focus.
- Markdown hard-wraps fenced code lines to the width.

## 1.0.0-alpha.10 — 2026-09-21

### Added

- `NAMED_COLORS` and a `Color` type on every color prop, so editors complete the
  names while hex and `rgb()` values stay valid.

### Changed

- The build moved from tsup to tsdown; TypeScript 7.
- `multiSelectReducer` takes `extraRows`; `MultiSelect` drops its placeholder item.
- The editor's unknown-key contract is pinned in the documentation.

## 1.0.0-alpha.9 — 2026-09-21

### Added

- `waitUntilExit()` on the render handle and `useApp().exit()`.
- `MultiSelect.onAddNew` can return the new item's value.

### Fixed

- A scroll viewport is the containing block of its overlays.

## 1.0.0-alpha.8 — 2026-09-21

### Fixed

- The editor treats an astral character (an emoji, for example) as one character.

## 1.0.0-alpha.7 — 2026-09-21

### Added

- Scroll viewports and `<ScrollBox>`.
- Multi-line editing and `<TextArea>`.
- The TTY backend decodes keys reported by code point (CSI-u, modifyOtherKeys).
- `TextInput` renders its `validate` error, gains `defaultValue`, and reads in
  dark themes.
- `gray` and the bright color names; unknown color names are reported on exit.
- A named key list and types; `TestBackend.press` rejects impossible names.
- A scripted publish that flips `exports` to `dist/` and always restores them.

### Fixed

- Readable `TextArea` text on its default light field.

## 1.0.0-alpha.6 — 2026-09-20

### Added

- Bracketed paste delivered as a single `paste` key.
- The mouse wheel as `wheelup` / `wheeldown` keys (opt-in).

## 1.0.0-alpha.5 — 2026-09-20

### Fixed

- Re-ordering keyed children no longer aborts Yoga.
- An empty `<Text>` takes one row.

## 1.0.0-alpha.4 — 2026-09-20

### Fixed

- Markdown layout is measured in grid columns, not display cells.

## 1.0.0-alpha.3 — 2026-09-20

### Added

- Markdown nested lists, source numbering and GFM tables.

### Fixed

- React is acquired through a single ESM import in the dist, so a consumer never
  ends up with two copies.
- East Asian Wide BMP emoji take two cells.

## 1.0.0-alpha.2 — 2026-08-07

### Added

- `borderBackgroundColor`; border cells inherit the box background.

## 1.0.0-alpha.1 — 2026-06-03

The first published release. What the four packages held at that point:

- `@flowtty/core`: the cell `Buffer`, `Style` and `Key` types, the `Backend`
  interface, the text `wrap` and display-width helpers, the editor and the
  select reducers, `TestBackend`; the adapter-facing `host` subpath with Yoga
  layout and paint.
- `@flowtty/react`: `render()` on a `react-reconciler` host, `<Box>` and
  `<Text>` with the flexbox prop set (borders with titles, padding, margin, gap,
  flex sizing and wrap, `alignContent`, min/max sizes, `aspectRatio`, `display`,
  absolute positioning, `zIndex`, `overflow`, `onLayout`), `useInput`,
  `useTerminalSize`, `FocusGroup` and `useFocus`, `Button`, `TextInput`,
  `Select`, `MultiSelect`, `Confirm`, `Form` and `useField`, `DialogHost` with a
  dialog stack, `Menu`, `<Static>`, `ErrorBoundary` and the `onError` option, a
  root abort signal, ticker-driven `Spinner`, `ProgressBar` and `TaskList`,
  `<Markdown>`, `<Link>` and OSC 8 hyperlinks, `<Table>`.
- `@flowtty/tty-backend`: the alt screen with a frame diff, raw-mode key
  parsing with modifiers, named and 24-bit color.
- `@flowtty/inline-tty-backend`: a redrawable live region with an append-only
  log above it, the backend behind `<Static>`.

