# Scrollbar look: glyphs + dim (design, short)

## Intent

The bar `<ScrollBox scrollbar>` / `<ScrollList scrollbar>` draws is heavy: a
bright solid `█` over a dim `│`. The chosen look (the preview app's "preset 2
dimmed"): the same glyphs, the thumb dimmed by default — plus per-call-site
customisation of both the glyphs and their brightness.

## Goals

- `scrollbar` accepts `boolean | { thumb?, track?, thumbDim?, trackDim? }`.
- Each glyph and each dim flag is a knob of its own; an object merges over the
  defaults.
- What the preview app (`packages/examples/scrollbar-preview/`) shows is what
  ships.

## Non-goals

- Colors, inverse, widths other than one cell.
- A render slot (`renderScrollbar`) — reconsidered only when a look needs more
  than glyph + brightness.

## Anti-goals

- Never paint a glyph wider than one cell: it would break the one-column
  geometry the padding column, selection and hit-testing are built around.
- No new state or renders beyond what the bar costs today.

## Constraints

- One implementation, in `ScrollBox.tsx`; `ScrollList` passes the prop through.
- Glyph width is checked with the core cluster-width helpers.
- Existing frame tests compare characters only and stay green: the default
  glyphs are unchanged.

## Approaches

1. Change the default look only — no knobs for taste. Rejected.
2. Glyph + dim fields on `scrollbar` — chosen; this is what the preview
   explored, with the knob shapes felt on real content.
3. Full render slot — rejected for now: coupled to the layout (the bar lives in
   the `paddingRight` column), much larger surface.

## Decisions

- Type: `ScrollbarLook = { thumb?: string; track?: string; thumbDim?: boolean;
  trackDim?: boolean }`; `scrollbar?: boolean | ScrollbarLook`.
- Defaults = the preview's "dimmed" preset: `thumb: '█', thumbDim: true,
  track: '│', trackDim: true`. `scrollbar` / `scrollbar={true}` means the
  defaults — the look change against today is exactly the dimmed thumb.
- A partial object merges over the defaults; `false` / omitted draws no bar,
  as today.
- Glyph contract: clipped to its first grapheme and painted only when it is one
  cell wide (`clusterWidth(g) === 1`), otherwise the default glyph is used.
- The dim flags map to the `Text` `dim` prop the bar already paints with.

## Left to the builder

- Test matrix: default look asserts `dim` on the thumb and the track cells, one
  object-override test, one bad-glyph (wide / multi-cluster) test, one
  `scrollbar={true}` == defaults test.
- Docs: `docs/layout.md` (the `scrollbar` row + a glyph note), `CHANGELOG.md`
  under Unreleased.
