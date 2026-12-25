# Components

The building blocks beyond `<Box>` and `<Text>`. Forms, focus and buttons are in [input.md](input.md); dialogs are in [app.md](app.md).

- [Text and Span](#text-and-span)
- [TextInput](#textinput)
- [Choosing](#choosing)
- [Select](#select)
- [ListSelect](#listselect)
- [ListMultiSelect](#listmultiselect)
- [Menu](#menu)
- [Checkbox](#checkbox)
- [TextArea](#textarea)
- [Table](#table)
- [Markdown](#markdown)
- [Canvas](#canvas)
- [Sparkline](#sparkline)
- [Chart](#chart)
- [Link](#link)
- [Tabs](#tabs)
- [Spinner](#spinner)
- [Shimmer](#shimmer)
- [ProgressBar](#progressbar)
- [TaskList](#tasklist)
- [Default colours](#default-colours)

## Text and Span

`<Text>` is a box that holds text: it takes the text-style props (`color`,
`backgroundColor`, `bold`, `dim`, `underline`, `inverse`, `strikethrough`, `link`)
and `wrap` — `'none'` (default), `'wrap'` (by word, a too-long word by character)
or `'truncate'` (one line, `…` in the last cell). A `<Text>` that sets no `color`
or `backgroundColor` takes the nearest ancestor box's — see
[Inherited colors](layout.md#inherited-colors).

**It is a box, not an inline span.** A `<Text>` inside a `<Text>` does not flow in
the line — a box lays its children out as flex items. For styled pieces *inside* a
line there is `<Span>`:

```tsx
<Text wrap="wrap">
  Press <Span bold color="cyan">q</Span> to quit, <Span bold color="cyan">Tab</Span> to move on.
  See <Span link="https://example.com/docs" underline>the docs</Span>.
</Text>
```

The spans and the text around them are joined into one line that is measured and
wrapped as a single paragraph, and a span's style carries across a line break.
Separate `<Text>`s in a `<Box flexDirection="row">` cannot do that: each wraps on
its own. Spans nest (the inner one adds to the outer one's style), the `<Text>`'s
own style is the base for all of them, and numbers, `{cond && …}` and `null` work
as in any JSX. A `<Span>` rendered on its own, outside a `<Text>`, is simply styled
text.

Only strings, numbers and `<Span>`s can be inlined. Put any other component inside
a `<Text>` and flowtty notes a warning — printed when the app exits, never over a
frame — that names this fix. Under the hood `<Text>` hands the host a `runs` prop
(`TextRun[]`), which custom components can pass to a `<Box>` directly.

## TextInput

A single-line field. Controlled (`value` + `onChange`) or, for a one-shot prompt,
uncontrolled (`defaultValue`).

```tsx
<TextInput value={slug} onChange={setSlug} onSubmit={save} onCancel={close}
  validate={(v) => (/^[a-z-]+$/.test(v) ? null : 'kebab-case only')} />
```

| Prop | |
|---|---|
| `value` / `onChange` | Controlled value. Omit `value` for an uncontrolled field. |
| `defaultValue` | Initial value of an uncontrolled field. |
| `onSubmit(value)` | Enter — only if `validate` passes. |
| `onCancel()` | Escape. |
| `validate(value)` | Return a message to reject a submit, `null` to accept. The message is drawn in red under the field and cleared by the next edit; `showError={false}` leaves that to you. |
| `mask` | Draw `•` per character (passwords). |
| `isFocused` | Override focus; by default the enclosing `<FocusGroup>` decides. |

Editing keys: ←/→, Home/End and Ctrl+A / Ctrl+E, Alt+←/→ (or Alt+B / Alt+F) by
word, Backspace / Delete, Alt+Backspace and Ctrl+W delete a word back, Alt+D a
word forward, Ctrl+K / Ctrl+U kill to the end / start. A paste is inserted at the
caret with its line breaks turned into spaces. An emoji is one character. For
several lines use [`<TextArea>`](#textarea).

`frame` is the field's look, the same three `Select` has so a form's fields
match: `field` (default) is the filled band, stretched across its column;
`none` is bare text sized to its content with no background, for a filter bar
(`Search: query_`); `border` is the band inside a bordered box, three rows tall.
The validation error line goes below whichever frame. Under the pointer the
field shows nothing (`TextArea` alike): a field is not an action, and a click
on it only focuses.

**Width.** In a column the field is as wide as the column. In a row it is as
wide as its text and grows as the text does — give it `width` to pin it (the
text then scrolls inside), or `flexGrow={1}` for the row's remaining share;
`flexShrink` passes through too. `frame="none"` is always sized to its text.

## Choosing

Four components let the person choose; they share one vocabulary and differ in
what they are for.

| Component | What it is | Reach for it when |
|---|---|---|
| `Select` | A one-line field showing the chosen value and `▾`; opens a popup to choose from. Single, or `multiple`. | A field among other fields, a filter bar — the options must not take room until wanted. Needs a `<DialogHost>`. |
| `ListSelect` | Every option on screen, one highlighted; the highlight *is* the value. | A full-screen picker, a dialog whose whole point is the choice. |
| `ListMultiSelect` | Every option on screen with a checkbox each; any number. | The same, for several — with `onAddNew` for "one that is not here yet". |
| `Menu` | A bar of commands with cascading panels. | Commands, not values: what the app can do, not what a field holds. |
| `Checkbox` | One yes / no, with a `mixed` state. | A single flag in a form; *select all* over a list. |

The vocabulary: `items` is a `SelectItem<T>[]` — `{ label, value }`, the label
shown and the value reported; `value` / `onChange` are controlled, `value` a
single `T` (or `undefined` for none) or a `T[]` always in the order of `items`;
`onSubmit` fires on Enter where a list is a step of its own (the lists — the
dropdown closes instead); `onCancel` on Escape; `onAddNew` on the multi
variants; typing filters where the list can be long (`Select`, `ListSelect`);
`isFocused` overrides the `FocusGroup`. `Menu` has its own `MenuItem` —
`{ key, label, submenu? }` — because a command is not a value.

## Select

A dropdown: the field shows what is chosen, the popup shows what can be.

```tsx
<Select items={regions} value={region} onChange={setRegion} width={24} placeholder="pick a region" />
<Select multiple items={tags} value={tags} onChange={setTags} width={24} />
```

The field is a focusable: Tab reaches it, Enter, Space, ↓ or a click on it opens
the popup — a floating dialog anchored under the field, or above it when there is
no room below, at least as wide as the field, showing at most `maxRows` rows
(default 8) and scrolling to keep the cursor in view. So a `<DialogHost>` above
the field is required: while the popup is open everything else is muted, as for
any dialog; without a host the field warns once and cannot open. In the popup
↑/↓ and the wheel move, typing narrows the list to labels containing what was
typed (`filter={false}` turns that off; the filter shows as a row above the
options while non-empty), Backspace widens, Enter picks and closes, Escape closes
with nothing changed; a click on a row picks it and closes the popup — with
`multiple` it toggles the row instead and leaves the popup open (see below); a
press outside the popup closes it without picking, reaching nothing else.

With `multiple`, `value` is the array of chosen values in the order of `items`;
Space (or a click) toggles a row and calls `onChange` at once, Enter closes.
The field lists the chosen labels, or says `N selected` when they would not fit
its `width`. `onAddNew` adds a "+ add new" row, as on `ListMultiSelect`: return
the new item's value — directly or as a promise — and it is selected once it
appears in `items`. `checkboxFrame="none"` draws the rows' checkboxes as glyphs
(`☑` / `☐`) instead of `[x]` / `[ ]` — see [Checkbox](#checkbox).

`frame` is the field's look: `field` (default) is the same filled band
`TextInput` draws, so a form's fields match; `none` is bare `value ▾`, sized to
its text, for a filter bar (`Sprint: current ▾  Tags: 2 ▾`); `border` is a
bordered box. `placeholder` (default `—`) shows when nothing is chosen. Focus is
shown as on the other fields: a bold value and a cyan arrow; while the popup is
open the arrow turns `▴` and the field is inverse. Under the pointer the value
is underlined, the arrow is not; a popup row underlines its label, as the
lists' rows do. `width`, `minWidth`,
`maxWidth`, `flexGrow` and `flexShrink` pass through to the box. `TextInput` has
the same `frame`.

## ListSelect

Pick one of a list. The highlighted item *is* the value.

```tsx
<ListSelect items={[{ label: 'Hobby', value: 'hobby' }, { label: 'Team', value: 'team' }]}
  value={plan} onChange={setPlan} onSubmit={confirm} />
```

↑/↓ move and wrap around; typing narrows the list to labels containing what was
typed (case-insensitive), Backspace widens it again; Enter calls `onSubmit`, Escape
`onCancel`. Every printable key goes to the filter. The generic parameter is the value type —
`<ListSelect<Plan> …>` in JSX keeps it, `createElement` loses it. A click on a
row moves the highlight there and reports `onChange`; it never submits.

## ListMultiSelect

Pick any number. `value` is the array of selected values, always in the order of
`items`.

```tsx
<ListMultiSelect items={tags} value={picked} onChange={setPicked} onSubmit={next}
  onAddNew={async () => (await askForTag()) ?? null} />
```

↑/↓ (or `k` / `j` — there is no filter here to need the letters) move, Space
toggles, Enter submits, Escape cancels. `onAddNew` adds a
"+ add new" row; return the new item's value — directly or as a promise, e.g.
after a sub-prompt in a dialog — and the component selects it and moves the cursor
onto it once it appears in `items` (adding it to `items` is the caller's job).
Return `null` for a cancelled prompt. `checkboxFrame="none"` draws the
checkboxes as glyphs (`☑` / `☐`) instead of `[x]` / `[ ]` — see
[Checkbox](#checkbox). A click on a row toggles it; a click on the add row is
Enter on it.

Both lists show focus: a colored, bold `▸` and a bold cursor row when focused, a
dim marker when not. The row under the pointer underlines its label (the marker
stays), so the hovered row and the cursor row read apart, and both show when
they are the same row.

## Menu

A bar of commands across the top of a full-screen app, with cascading panels.

```tsx
<Menu items={[{ key: 'file', label: 'File', submenu: [{ key: 'open', label: 'Open…' }, { key: 'quit', label: 'Quit' }] }]}
  onExit={exit}>
  <Page />
</Menu>
```

F10 engages the bar; ←/→ move along it, ↓/Enter open a panel, ↑/↓ move in it,
→ opens a submenu, Enter picks (the item's `onSelect`), Escape closes a panel and
then disengages. The mouse does the same: a click on a bar item engages the menu
and opens its panel (a click on the open one closes it, a click on another
switches), a click on a panel item does what Enter does on it, and a press
anywhere else while the menu is engaged collapses the panels and disengages —
that press is consumed, so the page under the menu does not act on it. While
the menu is engaged the page under it is `inert` — its `useInput` handlers and
its `onClick` boxes do not fire. `Menu` needs a full-screen backend and renders
nothing (with a one-shot warning) on an inline one. Its items are commands,
`{ key, label, submenu? }`, not values — see [Choosing](#choosing).

## Checkbox

One yes / no, or a *select all* over a list.

```tsx
<Checkbox label="notify me" checked={notify} onChange={setNotify} />

const all = picked.length === 0 ? false : picked.length === tags.length ? true : 'mixed';
<Checkbox label="select all" checked={all} onChange={(on) => setPicked(on ? tags.map((t) => t.value) : [])} />
<ListMultiSelect items={tags} value={picked} onChange={setPicked} onSubmit={next} />
```

Controlled: `checked` is `true`, `false` or `'mixed'` — some of what it stands
for, as the *select all* above while only some tags are picked. Space, or a
click on the checkbox whether or not it is focused, calls `onChange` with the
next state: the opposite of `checked`, and `true` from `'mixed'`. Enter is left
alone — in a form it is the submit, and a `Button` beside the checkbox listens
for it. It is a focusable: Tab reaches it, and focus shows as a cyan, bold
marker and a bold label; unfocused, a checked marker is green and an unchecked
one dim. Under the pointer the label is underlined — the marker, when there is
no label.

`frame` picks the marker: `brackets` (default) is ASCII and reads everywhere,
`none` is one glyph, the same glyphs Markdown's task lists draw.

| `checked` | `brackets` | `none` |
|---|---|---|
| `false` | `[ ]` | `☐` |
| `true` | `[x]` | `☑` |
| `'mixed'` | `[-]` | `⊟` |

The multi lists draw their rows with the same markers: `checkboxFrame="none"`
on `ListMultiSelect` and `Select multiple` switches them to the glyphs. Those
rows are not checkboxes of their own — the list's cursor, Space and clicks act
on them — so only the look is shared.

## TextArea

`<TextArea>` is the multi-line sibling of `<TextInput>`: soft wrap, a caret that
moves across visual rows (and can stand on a blank line), Home/End, word motion
and the kill bindings per line, and pastes inserted with their line breaks. Its
height is its row count, capped by `maxRows`, so the layout around it needs no
bookkeeping.

```tsx
<TextArea
  value={text} onChange={setText} onSubmit={send}
  maxRows={5}
  prefix={<Text color="cyan">› </Text>} continuationPrefix="  "
  placeholder="type a message"
  onKey={(key) => key.name === 'tab' && complete()}   // true = consumed
/>
```

- **Line breaks.** Enter submits; Shift+Enter and Alt+Enter insert a line
  break, the way every composer works — the TTY backend asks the terminal for
  the [kitty keyboard protocol](input.md#the-kitty-keyboard-protocol), which
  tells Shift+Enter from Enter. In a terminal without it, **backslash then
  Enter** inserts one too.
- **`onKey(key)`** runs before the field's own handling; return `true` to consume
  the key. That is how a host owns Enter, Tab, Escape, or history on up/down.
- **Caret.** Uncontrolled by default; a value replaced from outside (history,
  completion) puts the caret at its end. Pass `cursor` + `onCursorChange` to
  control it.
- **`prefix` / `continuationPrefix`** — a gutter before the first row of the value
  and before every other row; the text wraps in the width that is left.
- **`ghost`** — untyped completion drawn dim after the value while the caret is
  at its end, with the caret on the ghost's first character; not part of the
  value. **`suffix`** renders after it (a key hint). Typed text is never dimmed.
- **Under the pointer** nothing changes, as for `TextInput`: a click on the
  field only focuses it.

The pure parts are exported for custom fields: the editor reducer takes
`{ multiline: true, width }`, and `inputRows(value, width, cursor?)` /
`caretPosition(value, cursor, width)` give the row layout and the caret's place in it.

**Units.** `cursor` (and `InputRow.start`) is a UTF-16 index into the value, so
`value.slice(0, cursor)` is the text before the caret — but it only ever rests on
a character boundary: an emoji is two UTF-16 units and the editor steps over,
deletes and wraps it as ONE character. Widths and `caretPosition().col` are
display columns, the grid's unit (an emoji is two); `rowIndexAt(row, col)`
converts a column back to an index. The editor steps over a grapheme cluster (a
flag, an emoji with its modifiers, a base with its combining marks) as one
character. A paste's `\r\n` / `\r` become `\n` in the
reducer itself, so a host that builds its own `paste` key is covered too.

## Table

`<Table>` draws a data grid: `data` rows × `columns` definitions, with
box-drawing rules (`border`) or whitespace (`border="none"`).

```tsx
import { Table } from '@flowtty/react';

<Table
  data={[
    { name: 'Ann', role: 'Engineer', age: 30 },
    { name: 'Bo',  role: 'Designer', age: 27 },
  ]}
  columns={[
    { accessor: 'name', header: 'Name' },
    { accessor: 'role', header: 'Role' },
    { accessor: 'age',  header: 'Age', align: 'right' },
  ]}
/>
```

Each `TableColumn` has an `accessor` (a row key, or `(row, i) => string`), an
optional `header` (defaults to the key), `align` (`'left'` | `'right'` |
`'center'`), and `width` / `minWidth` / `maxWidth` bounds. Table-level props:
`border` (`'round'` default, `'single'`, `'double'`, `'bold'`, `'classic'`, or
`'none'`), `borderColor`, `cellPadding` (default 1), `showHeader` (default
`true`), `headerColor`, and `headerBold` (default `true`).

`onRowClick(index, key)` — a click on a data row; the header and the
horizontal rules report nothing. The table still handles no keys itself. A
row's click box includes its own vertical border cells (the `│` at each edge
and between columns). With `onRowClick` the row under the pointer underlines
its cells — over the selected row's bar too — and the header never does;
without it the table shows no hover.

**Fit-to-width.** With no `width` prop the table measures its container (via
`onLayout`, falling back to the terminal width before the first layout) and
shrinks the widest columns — truncating cells with `…` — so the grid never
exceeds the available space. Pass `width` to fix the total budget. Columns are
only shrunk, never stretched.

**Horizontal scroll.** `horizontalScroll` keeps the columns' natural widths and
scrolls instead of shrinking: `scrollLeft` says how many columns are off the
left edge (controlled, clamped by core to `maxScrollLeft`), `onScrollMetrics`
gives the range (`contentWidth`, `viewportWidth`, `scrollLeft`, `maxScrollLeft`).
Add `stickyFirstColumn` to pin the first column at the left edge while the rest
slides under it — vertical rules, header cell and selected bar included.

```tsx
<Table data={rows} columns={cols} width={60} horizontalScroll scrollLeft={x}
  stickyFirstColumn onScrollMetrics={setMetrics} />
```

Give `width` (or put the table in a flex child narrower than its rows) so the
box has a viewport to scroll inside — in a content-sized column the box simply
grows to the rows' natural width and `maxScrollLeft` stays 0.

**Sticky header.** `scrollable` grows into its height and windows the rows
around `selectedIndex`; the top rule, the header and its rule stay pinned.

**Selection.** A `<Table>` is its own selection scope: a drag that starts in the
grid is confined to it, so sweeping a column never runs into whatever sits
beside the table. What comes out is the rows exactly as they are painted — rules
and padding included, as in the terminal's own selection. See
[Selection](input.md#selection).

> Column widths are **display columns** (`stringWidth`): a CJK ideograph or an
> emoji takes two, so rules stay aligned on any row (see
> [Display width](terminal.md#display-width)).

## Markdown

`<Markdown>` renders a markdown string as styled terminal text. It's a
best-effort, line-based renderer — not a CommonMark implementation — covering
the subset that reads well in a cell grid:

```tsx
import { Markdown } from '@flowtty/react';

<Markdown>{`
# Heading

A paragraph with **bold**, *emphasis*, \`inline code\` and a [link](https://x).

- bullet one
- bullet two

> a blockquote

\`\`\`ts
const x: number = 1;
\`\`\`
`}</Markdown>
```

Style mapping (the terminal cell model has no italic):

| Markdown            | Rendered as                                  |
|---------------------|----------------------------------------------|
| `# … ######`        | bold + a per-level color, dim `#` prefix kept |
| `**bold**`          | bold                                         |
| `*emphasis*`        | underline (no italic in a cell grid)         |
| `` `code` ``        | cyan                                         |
| `[text](url)`       | link ink (blue on a light terminal, blueBright on a dark one) + underline; url emitted as an OSC 8 hyperlink (clickable on capable backends) — see [Link](#link) |
| `![alt](src)`       | dim `alt` text (images can't render in a TTY)|
| `> quote`           | dim, with a `│ ` gutter                      |
| `- ` / `1. ` lists  | colored marker + hanging indent on wrap; an indented run nests under the item above it; ordered items keep their source number (`3.` stays `3.`) |
| `- [ ]` / `- [x]`   | `☐` / green `☑` task checkboxes — at any nesting depth, and after the number on an ordered item. The label stays plain text: a checked item is not struck through or dimmed |
| GFM tables          | padded columns, bold header over a dim rule, `:--` / `:-:` / `--:` alignment; a table wider than the width shrinks its widest column and wraps those cells |
| ` ```lang ` fences  | a dim label row over a dim `│ ` gutter, with per-language token colors — see [Fenced code blocks](#fenced-code-blocks) |
| `---`               | a dim horizontal rule                        |

The colors in this table are the defaults: see [Markdown colours](#markdown-colours)
to set your own.

> Wrapping and table columns are measured in **display columns**, the same as
> `<Table>`, so columns stay aligned on rows with CJK / emoji (see
> [Display width](terminal.md#display-width)).

Emphasis is **asterisk-only** on purpose: `_` is left alone so `snake_case`
identifiers in prose aren't mangled.

**Why pre-wrap instead of leaning on Yoga's `flexWrap`?** The component lays the
markdown out into a flat list of styled *visual lines* (`layoutMarkdown(src,
width)`), each a run of styled spans, pre-wrapped to the resolved width. That
gives a stable line count, so a host that paginates by row — like the
`articles-tui` example, which slices the body by terminal height — can page
through rendered markdown exactly the way it pages raw text. `layoutMarkdown` is
exported for that use; `<Markdown>` itself just measures its width (via
`onLayout`) and renders every line. Pass an explicit `width` to skip the
measure-and-relayout paint.

A rendered document is a likely thing to copy out of, and a drag gives back the
document — not the frame around it. The **frame is never copied**: a fenced
block's `│ ` gutter and its line-number column, its label row (`ts ·
src/app.ts`) and its `… N more lines` notice, and a blockquote's `│ ` bar. They
are painted exactly as before and simply left out of every selection, so a drag
over a fenced block returns the block's source, character for character — the
same string `onCodeBlocks` reports.

A row that is frame from edge to edge — the label, the notice — is skipped
whole, not returned as a blank line, so a quote followed by a labelled block
copies with the one blank line the document has. An empty line inside a block
is content and survives.

What IS content: a list marker (`• `), a task checkbox (`☐`/`☑`), a heading's
`##`, a diff's `+` / `-` / space column (a copied diff has to still apply), and,
with `codeFence="literal"`, the ` ``` ` fence rows — there the author chose to
show them.

A wrapped row comes back as the one line it was written as: a paragraph,
heading or list item, a quoted paragraph (without its bar), and a code line the
wrap cut (rejoined at the exact column, gutter and all left behind). With
`codeWrap="truncate"` a copy returns **what is on screen**, ellipsis included —
the cut text is the row, and the characters past it were never painted.

Put the `<Markdown>` in a `<Box selectionScope>` (or a `<ScrollBox>`, which is
one already) so a drag stops at the pane instead of running into whatever is
beside it. See [Selection](input.md#selection).

`onCodeBlocks` reports each fenced block's raw `source`, which is what a
"copy this block" key hands to the clipboard — no gutter, no wrapping, no
`maxCodeRows` cap:

```tsx
function Doc({ source }: { source: string }) {
  const { copy } = useApp();
  const [blocks, setBlocks] = useState<MarkdownCodeBlock[]>([]);
  useInput((key) => { if (key.name === 'y') copy(blocks.at(-1)?.source ?? ''); });
  return <Markdown onCodeBlocks={setBlocks}>{source}</Markdown>;
}
```

> The `articles-tui` example opens article `.md` files rendered this way by
> default; press `R` to flip to the **raw source view** — the markdown source
> shown verbatim but syntax-highlighted in place (markers kept and dimmed,
> headings/lists/links/fences colored, fenced-code token-colored). That view
> uses `highlightMarkdownSource(src, width, wrap)`, the source-preserving
> counterpart to `layoutMarkdown` (it never collapses whitespace, so code
> indentation survives, and it hard-wraps rather than word-wraps).

### Fenced code blocks

A fenced block is framed **quietly**: no literal backticks. The first row is a
dim label — the language, the title, or `lang · title` when the info string
carries both — and every code row sits behind a dim `│ ` gutter. There is no
closing row. A block with neither a language nor a title gets no label row at
all, just the gutter.

```
ts · src/app.ts
│ export function greet(name: string) {
│   return `hi ${name}`;
│ }
```

The gutter is the only glyph added to a code row (two cells, so the code has
`width - 2` to live in), which keeps the block copyable by eye — and copyable
exactly via [`onCodeBlocks`](#reading-the-blocks-back-out). Unlike the
blockquote gutter it carries no color and does **not** dim the code behind it.

**Highlighted languages.** The fence label picks the highlighter, matched
case-insensitively (` ```TS ` works). Anything not listed — and a block with no
label at all — renders as **normal text**: not dim, not colored. Dim inside a
code block means one thing only: a comment.

| Language | Other labels | Colored |
|----------|--------------|---------|
| `diff` | `patch` | added lines green, removed red, hunk headers cyan, file headers bold |
| `javascript` | `js`, `jsx`, `mjs`, `cjs`, `node` | keywords, strings, numbers, comments, JSX tags and attributes |
| `typescript` | `ts`, `tsx` | keywords, strings, numbers, comments, JSX tags and attributes |
| `json` | `jsonc`, `json5` | keys, strings, numbers, true / false / null |
| `html` | `htm`, `svg`, `vue` | tags, components, attribute names and values, comments, entities |
| `xml` | `xhtml`, `xsd`, `xsl`, `xslt`, `plist`, `pom`, `rss` | tags, attributes, the XML declaration, DOCTYPE, CDATA, comments, entities |
| `css` | `scss`, `less`, `sass` | selectors, property names, values, @rules, comments |
| `shell` | `sh`, `bash`, `zsh`, `ksh` | the leading command, keywords, strings, variables, comments |
| `console` | `shell-session`, `shellsession`, `terminal` | prompt lines highlighted as shell, output dim |
| `yaml` | `yml` | keys, strings, numbers, booleans, comments |
| `toml` | `ini`, `cfg`, `conf` | section headers, keys, strings, numbers, comments |
| `sql` | `psql`, `mysql`, `postgres`, `postgresql`, `sqlite` | keywords (case-insensitive), strings, numbers, comments |
| `python` | `py` | keywords, strings (including triple-quoted), numbers, decorators, comments |
| `go` | `golang` | keywords, strings (including raw backticks), numbers, comments |
| `rust` | `rs` | keywords, strings (including raw), lifetimes, macros, numbers, comments |
| `c` | `h` | keywords, strings, numbers, comments, preprocessor directives |
| `cpp` | `c++`, `cc`, `cxx`, `hpp`, `hh`, `hxx` | keywords, strings, numbers, comments, preprocessor directives |
| `java` | — | keywords, strings (including text blocks), numbers, annotations, comments |
| `kotlin` | `kt`, `kts` | keywords, strings (including triple-quoted), numbers, annotations, comments |
| `swift` | — | keywords, strings (including triple-quoted), numbers, attributes, comments |
| `csharp` | `cs` | keywords, strings, numbers, attributes, comments |
| `pmc` | — | Post machine source: keywords, step labels, calls, numbers, comments |
| `pma` | — | Post machine assembly: directives, mnemonics, labels, symbols, numbers, comments |
| `tmc` | — | Turing machine source: keywords, symbol literals, numbers, doc and line comments |
| `tma` | — | Turing machine assembly: directives, mnemonics, labels, numbers, comments |

`text`, `log`, `plain`, `txt` and `none` are explicitly plain — a way to say "do
not highlight this" rather than a language nobody has written a highlighter for.
The last four entries are the Post / Turing tape-machine toolchains: a source
language (`pmc` / `tmc`) and an assembly stage (`pma` / `tma`) for each machine.

The list is exported as `HIGHLIGHTED_LANGUAGES`, so an app can tell its users
what to expect (a `/languages` command, a settings pane) without duplicating it:

```ts
import { HIGHLIGHTED_LANGUAGES, type HighlightedLanguage } from '@flowtty/react';

for (const lang of HIGHLIGHTED_LANGUAGES) {
  console.log(lang.name, [lang.name, ...lang.aliases].join(' '), lang.colors);
}
```

**Highlighting is line- and table-based, not a parser.** Each language is a small
table of keywords, comment markers, string rules and a few regexes, run over the
block one line at a time with just enough state carried across lines to close a
block comment or a triple-quoted string. That is what keeps it dependency-free
and fast (thousands of lines in a few milliseconds), and it has a price — the
known rough edges:

- Text *between* JSX tags stays plain; the tags, attributes and `{…}`
  expressions are colored.
- `<T,>(x) => x` — the trailing-comma type parameter written to disambiguate a
  generic arrow in a `.tsx` file — mis-colors one segment as a tag.
- A nested CSS block written on one line (`a { b { color: red } }`) can read the
  inner name as a declaration instead of a selector.
- A shell heredoc body is highlighted as shell, not as the text it usually is.
- In a `console` block a leading `>` is **not** a prompt: tool output is full of
  lines like `> pkg@1.0.0 test`, and reading those as commands is the worse
  mistake. `$` and `#` prompts work.

**Info string.** The language is the **first word only**; everything after it is
metadata. A title (shown in the label) can be written four ways:

| Info string                        | Language | Title        |
|------------------------------------|----------|--------------|
| ` ```ts `                          | `ts`     | —            |
| ` ```ts title="src/app.ts" `       | `ts`     | `src/app.ts` |
| ` ```ts title='src/app.ts' `       | `ts`     | `src/app.ts` |
| ` ```ts title=src/app.ts `         | `ts`     | `src/app.ts` |
| ` ```ts src/app.ts `               | `ts`     | `src/app.ts` |
| ` ```ts twoslash `                 | `ts`     | — (a bare word with no `/` or `.` is not a file name) |

**Streaming.** An opening fence with no closing fence yet is still a code block
through the end of the input, so a reply that streams in doesn't render as a
paragraph and then jump to a block when the fence lands. The block reports
`closed: false` until it does. Tilde fences (`~~~`) work the same way, and a
fence of four or more characters can hold shorter fences as content — a fence
closes a block only when it uses the same character and is at least as long.

**Options.** Every option below is accepted both as a `<Markdown>` prop and as
`layoutMarkdown(src, width, options)`'s third argument:

| Option        | Type                    | Default  | Effect |
|---------------|-------------------------|----------|--------|
| `codeFence`   | `'bar' \| 'literal'`    | `'bar'`  | `'literal'` restores the old look: the ` ``` ` fences printed literally and dim, no label row, no gutter, code at the full width |
| `codeWrap`    | `'wrap' \| 'truncate'`  | `'wrap'` | `'wrap'` hard-breaks an over-long code line onto more rows, carrying token colors across the break. `'truncate'` keeps one row per source line and ends a cut one with `…`, styled like the text it replaced |
| `maxCodeRows` | `number`                | unset    | Caps the **rendered** rows of one block. Past the cap the block ends with a dim `… N more lines` row (behind the gutter), where N counts the **source** lines left out |
| `lineNumbers` | `boolean`               | `false`  | Dim, right-aligned source line numbers between the gutter and the code (`│  7 code`). The gutter sizes itself from the largest number and takes that width off the code; a wrapped continuation row keeps the bar and leaves the number blank. A diff is numbered from its hunk headers — see [Diff blocks](#diff-blocks) |
| `diffBackground` | `boolean`            | `true`   | Faint green / red bands behind a diff's added / removed rows. Off, those rows are exactly as they would be with no bands — see [Diff blocks](#diff-blocks) |
| `tokenColors` | `MarkdownTokenColors`  | unset    | Per-token styles for a fenced block, merged over the defaults: a token left out keeps what it has. Names the colors above **and** a diff row's ink and band (`added` / `removed`, `color` / `background`) — see [Diff blocks](#diff-blocks) |
| `proseColors` | `MarkdownProseColors`  | unset    | Per-role styles for the prose around the blocks — headings, inline code, links, list markers, the quote bar — merged the same way — see [Markdown colours](#markdown-colours) |

```tsx
<Markdown codeWrap="truncate" maxCodeRows={20} lineNumbers>{reply}</Markdown>
```

> In `'literal'` mode a block's title is not printed (there is no room for it on
> a ` ```lang ` line), a `~~~` block is drawn with backtick fences, and the label
> of an auto-detected diff is not added — the fence is shown as written. The
> other options apply in both modes; with `'literal'`, line numbers appear
> without a bar.

### Markdown colours

Every default color of the prose is a **named** palette color (`magenta`, `cyan`,
`blue`, `yellow`), so the terminal's own palette decides what it looks like. On the
terminal's own ground that is usually right; on a ground the app paints itself it
may not be — a dark `blue` heading vanishes on a dark panel. `proseColors` names
your own, role by role, with the same shape and merge rules as `tokenColors`: a
bare color is the role's ink, a style may also set `dim` / `bold`, and a role or a
field left out (or `undefined`) keeps its default.

| Role         | Draws                                        | Default |
|--------------|----------------------------------------------|---------|
| `heading1`   | a `#` heading's text                          | `magenta` |
| `heading2`   | a `##` heading's text                         | `cyan` |
| `heading3`   | a `###` heading's text, and every deeper one  | `blue` |
| `code`       | inline `` `code` ``                           | `cyan` |
| `link`       | a link's label (it stays underlined)          | `blue` |
| `listMarker` | a list's `•` and an ordered item's number     | `yellow` |
| `quote`      | a blockquote's `│ ` bar                       | `cyan`, dim |

A heading stays bold whatever its style says, and a quote's text stays dim — the
roles color the element, they do not change what it is. `highlightMarkdownSource`
takes the same `proseColors` for its headings, inline code, links and markers.

```tsx
<Markdown proseColors={{ heading1: '#d77757', heading2: '#d77757', heading3: '#d77757', code: '#b1b9f9' }}>
  {reply}
</Markdown>
```

### Diff blocks

A ` ```diff ` (or ` ```patch `) block is read a row at a time — that is what a
diff *is* — and each row is colored by its leading character: added rows green,
removed red, `@@ … @@` hunk headers cyan, file headers (`diff --git`, `index`,
`+++`, `---`, `new file mode`, `rename …`) bold. Context rows are normal text.

**Auto-detection.** A block with **no label** that carries a hunk header or a
`diff --git` line is highlighted as a diff, and its label row then reads a dim
`diff` — the rows are colored as a patch, and nothing else on screen would say
why. A bare `+ … / - …` block does not count: far more often that is a list.

**Row bands.** Added and removed rows wear a faint background across the full
width of the code area — padded out, so the band is solid on a short line and on
every wrapped continuation row. The gutter and the line-number column stay
outside it. The band only decorates the row; it never rewrites it, so the `+` /
`-` characters still carry the meaning on their own.

The two colors are dark 24-bit values (`#003b00` / `#3b0000`) chosen for how they
**downgrade**, since the layout cannot know what the terminal can show:

| Terminal            | Added band        | Removed band      | Still readable?                                                                                      |
|---------------------|-------------------|-------------------|------------------------------------------------------------------------------------------------------|
| truecolor           | `#003b00`         | `#3b0000`         | yes — faint, with green / red text on top                                                             |
| 256 colors          | dark green (`22`) | dark red (`52`)   | yes, though red on dark red is the tightest pairing                                                   |
| 16 colors           | black             | black             | the text is unharmed, but both bands go neutral — the `+` / `-` and the text colors carry the meaning |
| `NO_COLOR` / no TTY | none              | none              | yes — the row text is unchanged, `+` / `-` only                                                       |

Because a 16-color terminal has no faint green, the bands there become plain
black: invisible on a black background, a dark stripe on a light one. Set
`diffBackground={false}` when that is the wrong trade — the rows are then exactly
as they would be with no bands at all.

**Own colors.** The two inks and the two bands are the defaults: `tokenColors`
recolors them per call — `added` / `removed`, each with its `color` and
`background` — so a host with a palette of its own draws a diff with it. On a
light terminal the dark bands are what a palette replaces, under the same inks.
A token that names no `background` keeps the band above, and
`diffBackground={false}` still removes every band whatever the palette says.

**Line numbers.** With `lineNumbers`, a diff is numbered the way the patch
numbers it rather than 1..n: each `@@ -a,b +c,d @@` header restarts the count, a
removed row shows its line in the **old** file, an added or context row its line
in the **new** one, and hunk / file header rows leave the gutter blank. A diff
that carries no hunk header has nothing to count from, so its numbers stay blank.

```
diff
│    --- a/src/app.ts
│    +++ b/src/app.ts
│    @@ -10,3 +20,4 @@
│ 20  const app = start();
│ 11 -app.listen(3000);
│ 21 +app.listen(port);
│ 22  export default app;
```

### Reading the blocks back out

`layoutMarkdownDetailed(src, width, options)` returns `layoutMarkdown`'s rows
**and** a descriptor per fenced block, so a host can offer "copy this block".
`layoutMarkdown` is a thin wrapper over it.

```ts
interface MarkdownCodeBlock {
  lang: string;
  title?: string;
  /** The block as written — no gutter, no wrapping, no row cap. */
  source: string;
  /** Index of the block's first output row, label row included. */
  startLine: number;
  /** Index one past its last output row. */
  endLine: number;
  /** False while a streamed block's closing fence hasn't arrived. */
  closed: boolean;
}
```

The range is half-open and indexes the same array a paginating host slices, so
`lines.slice(startLine, endLine)` is exactly the block's rows — enough to
highlight the one under the cursor.

`<Markdown onCodeBlocks>` surfaces the same list. It fires when the list
*changes* (compared by content, not identity), so a repaint that leaves the
blocks alone doesn't call it again:

```tsx
const [blocks, setBlocks] = useState<MarkdownCodeBlock[]>([]);
useInput((key) => {
  if (key.name === 'y' && blocks[0]) copyToClipboard(blocks[0].source);
});
return <Markdown onCodeBlocks={setBlocks}>{reply}</Markdown>;
```

Getting the text onto the system clipboard is the app's business — an OSC 52
write, `pbcopy`, whatever the host prefers. `<Markdown>` only hands you `source`.

## Canvas

A box whose content is painted cell by cell — the primitive under charts that
are not text.

```tsx
import { Canvas } from '@flowtty/react';

<Canvas width={40} height={8} border="single" draw={(s) => {
  // s.width / s.height: the content rect (border and padding excluded)
  for (let x = 0; x < s.width; x++) {
    const y = s.height - 1 - Math.round((Math.sin(x / 4) + 1) * (s.height - 1) / 2);
    s.set(x, y, '•', { color: 'cyan' });
  }
  s.text(0, 0, 'sin', { dim: true });
}} />
```

`<Canvas>` is `<Box>` plus `onPaint` (see [Drawing cell by cell](layout.md#drawing-cell-by-cell)):
layout, border, padding, `backgroundColor`, `overflow`, `display` and
`selectable` are the box's; `draw(surface)` writes into the content rect with
local coordinates — `set(x, y, char, style?)`, `fill(x, y, w, h, char?, style?)`,
`text(x, y, str, style?)`, and `get(x, y)` to read what is already there. The
drawing replaces the cells under it and runs before the box's children, so a
child is a layer on top. Styles are `TextStyle` (`color`, `backgroundColor`,
`bold`, `dim`, `underline`, `inverse`, `strikethrough`, `link`), laid over the
box's ink and ground. `draw` runs on every paint and knows its size — no
`onLayout` round trip.

## Tabs

A tab bar in the ratatui `Tabs` look — `│ a │ b │ c │`, the active tab inverse
and bold — and, with children, the panels below it.

```tsx
import { Tabs } from '@flowtty/react';

<Tabs
  tabs={[{ value: 'overview', label: 'Overview' }, { value: 'config', label: 'Config' }]}
  value={tab}
  onChange={setTab}
>
  <Box key="overview">overview body</Box>
  <Box key="config"><TextInput value={name} onChange={setName} /></Box>
</Tabs>
```

Controlled: `value` is the active tab's `value`, `onChange` reports the new one.
Focused (via the enclosing `FocusGroup`, or `isFocused`), `←`/`→` and `h`/`l`
move with wrap, `Home`/`End` jump, and a click on a tab label picks it and
focuses the bar; a key it does not own falls through. Focus shows on the `│`
separators: cyan bold (`PALETTE.focus`) focused — the same mark a focused
`Checkbox` or `Select` wears — and dim unfocused; the active tab stays inverse
and bold either way, and under the pointer an inactive label is underlined.
The bar's chrome (the separators and the tab labels) is `selectable={false}` —
a drag over the tab bar copies nothing; the panels are ordinary selectable
content.

Children are panels keyed by a tab's `value` (`key={String(value)}`): only the
active tab's child is shown, the others are rendered under `display="none"` —
still mounted, so a field keeps its text and a list its scroll offset across a
switch, while layout, paint and hit-testing skip them, and the hidden subtree
is out of focus and input (`useFocus` does not register there; its `useInput`
is muted). A child with no key, or a key that names no tab, is always shown.

## Sparkline

A one-line chart: one block per value, eight heights — `▁▂▃▄▅▆▇█`.

```tsx
import { Sparkline } from '@flowtty/react';

<Box flexDirection="row"><Box dim>build </Box><Sparkline values={[2, 3, 3, 7, 9, 6]} color="cyan" /></Box>
// build ▁▂▂▅▆▄
```

`values` — the series; one cell each. `width` — cap the cells: a longer series is
bucketed, the peak of each bucket kept. `min` / `max` — the scale; unset it is
the series' own range, so two sparklines share one scale only when both are
given (`min={0} max={100}` for percentages). A flat series sits mid-height
(`▄`), never at the floor. `color` — the blocks' ink; unset, the surrounding
ink. No axes and no labels — a `<Chart>` is the one with those.

## Chart

A line chart on `<Canvas draw>`: axes, tick labels and the plot, sized from
the content rect inside `draw` — no `onLayout` round trip.

```tsx
import { Chart } from '@flowtty/react';

<Chart width={52} height={10} border="round" series={[{ data, color: 'cyan' }]}
  yLabel={(v) => v.toFixed(1)} xLabels={['t0', 't1', 't2']} />
// ╭──────────────────────────────────────────────────╮
// │ 1.0│        ⡠⠊⠢⡀                    ⡔⠑⡄        │
// │    │      ⢀⠔⠁  ⠈⠑⢄                ⢠⠊  ⠈⠢⡀      │
// │    │     ⡰⠁       ⠑⠢⣀            ⡔⠁     ⠘⢄     │
// │    │   ⢠⠊            ⠑⠤⡀       ⡠⠊         ⠑⡄   │
// │    │ ⢀⠔⠁               ⠈⠢⣀   ⢀⠎            ⠈⠢⡀ │
// │ 0.0│⡠⠃                    ⠑⢄⠔⠁               ⠘⢄│
// │    └t0───────────────────t1──────────────────t2│
// ╰──────────────────────────────────────────────────╯
```

`series` — the data (`{ data, color? }`); the first series is plotted — one
cell carries one foreground, so a second series in the same cell shares its
colour (a braille chart is for one line at a time). `min` / `max` — the y
domain; unset it is the data's own range. `yLabel` — format a y tick; given,
the plot gets a `│` axis and the labels left of it, and the domain's top and
bottom are labelled; unset, the plot fills the whole box. `xLabels` — a `└`
row under the plot with the labels spaced across it. `braille` — a dot grid of
2×4 dots per cell, 8× the cell resolution (default `true`); `false` draws one
`•` per cell. `axisColor` — ink of the axis and labels (default dim).

Braille limits: one colour per cell (the 8 dots share the foreground), and
the glyphs are not meaningful text — set `selectable={false}` on the chart
box if a drag over it should copy nothing. Consecutive samples are connected
through every dot between them (the `line` of `brailleGrid` in `@flowtty/core`
is what `Chart` draws with), so a slope never leaves a gap.

## Link

`<Link href>` renders a terminal hyperlink. On a backend that advertises the
`hyperlinks` capability (the TTY backends, when the terminal supports it), the
label is emitted as an [OSC 8](https://gist.github.com/egmontkob/eb114294efbcd5adb1944c9f3cb5feda)
hyperlink — clickable (or ⌘/Ctrl-click) in supporting terminals. Where it can't
(a plain pipe, the headless test surface, or a terminal that ignores OSC 8 such
as Apple Terminal.app), it degrades to the styled label followed by a dim
`(url)` so the address is still reachable.

```tsx
import { Link } from '@flowtty/react';

<Link href="https://example.com">the docs</Link>
// capable terminal:  the docs        (clickable)
// otherwise:         the docs (https://example.com)
```

| Prop              | Default  | Notes                                                        |
|-------------------|----------|--------------------------------------------------------------|
| `href`            | —        | Target URL. Control bytes are stripped before emission.      |
| `children`        | `href`   | Visible label; falls back to the URL itself.                 |
| `color`           | scheme ink | Label color (always underlined): `blue` on a light terminal, `blueBright` on a dark one, and unset — the surrounding ink — while the scheme is `unknown`. |
| `showUrlFallback` | `true`   | Append ` (url)` when the backend can't render a clickable link and the label differs from the URL. |

`hyperlinks` is a backend **capability flag** (like `fullScreen`): omitted means
"can't", so `<Link>` degrades gracefully rather than promising a clickable link
the terminal won't honor. OSC 8 support is a property of the *terminal*, not of
stdout being a TTY, and there's no escape-sequence query for it — so the TTY
backends sniff the environment (`TERM_PROGRAM` allowlist, `VTE_VERSION`,
`WT_SESSION`, …; Apple Terminal.app is excluded). Override with
`FORCE_HYPERLINKS=1` / `=0`. The painter always emits the OSC 8 bytes; the flag
only governs `<Link>` fallback (rendered-markdown links emit OSC 8 either way).
The URL rides in the cell `Style.link`, so it threads through the same paint +
frame-diff path as visual attributes.

## Spinner

`<Spinner>` is an animated busy indicator built on `useTicker`. Mount it while
work is in flight; unmount it when done (the animation stops on unmount and on
whole-app teardown automatically).

```tsx
import { Spinner } from '@flowtty/react';

<Spinner />                                  // default 'dots' set
<Spinner type="line" label="Building" />     // named set + trailing label
<Spinner frames={['🌑','🌒','🌓','🌔','🌕']} interval={120} color="cyan" />
```

Props:

- `type` — named frame set: `'dots'` (default), `'line'`, `'simpleDots'`, `'arc'`, `'circle'`.
- `frames` — a custom frame list (overrides `type`); keep frames equal-width to avoid jitter.
- `interval` — ms per frame (defaults to the chosen set's natural cadence).
- `label` — optional text rendered one space after the glyph.
- `color` — applied to the spinner glyph (named / `#rrggbb` / `rgb(...)`).

The frame sets are a curated subset of the cli-spinners catalogue, inlined so
the package stays dependency-free.

## Shimmer

`<Shimmer>` is a running label that does not blink: a bright band travels along
the text while something is in flight. It replaces the "blink the whole label
between two colours" pattern — the text stays readable, and only a few cells
change from one frame to the next.

```tsx
import { Shimmer } from '@flowtty/react';

<Shimmer color="gray" highlight={['cyan', 'white', 'cyan']} running={busy}>Running tests</Shimmer>
<Shimmer highlight="yellowBright" width={5} direction="rtl">Syncing</Shimmer>
```

Props:

- `children` — the text, as a **raw string only**. The band colours the text
  character by character, so it needs the characters; elements are not accepted
  (the prop type is `string`).
- `color` — the text's own colour. Unset, it is inherited like any `<Text>`.
- `highlight` — the band: one colour, or several for a gradient across the band
  (the first colour at its leading edge). Default `'white'` — a guess that reads
  poorly on a light theme; pass the app's own accent colours.
- `width` — the band in cells. Default 3; anything below 1 is 1.
- `interval` — ms per one-cell step. Default 80.
- `direction` — `'ltr'` (default) or `'rtl'`.
- `running` — default true. While false there is no ticker and the text is a
  still frame in its base colour: one `<Text>`, no spans, no repaints. Flipping
  it back resumes.
- `limit` — the character limit, default 64: at most this many characters
  (grapheme clusters, from the start) are ever under the band. Characters past it stay
  in the base colour and the band never travels over them, so the number of runs
  a frame produces is bounded whatever the length of the text.

The band enters from before the first character, crosses the text and leaves
past its end before it comes round again. Each frame is folded into a few
`<Span>` runs — the text before the band, the band's cells, the text after —
never one span per character. Characters are grapheme clusters: a wide glyph
is one character and the band walks over it as one step of two columns. The
animation rides on `useTicker`, so it stops on unmount and on
whole-app teardown.

## ProgressBar

`<ProgressBar>` is a determinate bar driven entirely by props — re-render with a
new `value` to advance it (it does not self-animate).

```tsx
import { ProgressBar } from '@flowtty/react';

<ProgressBar value={0.5} />                          // fills the row, 50%
<ProgressBar value={3} total={4} width={20} showPercent />
<ProgressBar value={done} total={files} styles={{ filled: 'green' }} />
```

Props:

- `value` — progress; a 0..1 fraction unless `total` is set, then it's `value / total`.
- `total` — optional denominator; the fraction is clamped to 0..1.
- `width` — fixed cell width. Omit to **fill the row** (measured via `onLayout`).
- `char` / `emptyChar` — filled / empty glyphs (default `█` / `░`).
- `showPercent` — append a ` NN%` readout; in fill mode it reserves its own space
  so the bar measures the remainder.
- `styles` — per-part styles, the one place colour lives: `filled`, `empty`,
  `percent` (the appended readout). Each is a `TextStyle` (`color`,
  `backgroundColor`, `bold`, `dim`, `underline`, `inverse`, `strikethrough`,
  `link`) or a bare colour (≡ its `color`). A role left out keeps its default:
  the empty cells are dim in the surrounding ink, everything else takes the
  surrounding ink. Give `empty` a colour when the ground is the app's own and
  the dim cells would vanish.

```tsx
<ProgressBar value={done} total={files} showPercent
  styles={{
    filled: 'cyan',
    empty: { color: '#444444', dim: true },
    percent: { color: 'black', backgroundColor: 'magenta' },
  }} />
```

## TaskList

`<TaskList>` renders a vertical checklist where each task shows a state icon —
`◌` pending, an animated spinner while running, `✓` success, `✗` error, `↓`
skipped. It's data-driven: update a task's `state` and re-render to advance it.

```tsx
import { TaskList } from '@flowtty/react';

<TaskList tasks={[
  { label: 'Install deps', state: 'success' },
  { label: 'Compile',      state: 'running' },
  { label: 'Test',         state: 'error', detail: '2 failing' },
  { label: 'Deploy',       state: 'pending' },
]} />
```

Each `TaskItem` has a `label`, an optional `state` (default `'pending'`), and an
optional `detail` (dimmed text after the label). `spinnerType` picks the spinner
set used for running tasks. Running tasks animate via `<Spinner>` (and thus
`useTicker`), so they stop cleanly on unmount / teardown.

## Default colours

Components take their default colours from one table, `PALETTE`, exported from
`@flowtty/react`: `success` green, `error` red, `warning` yellow, `info` cyan,
`accent` magenta, `secondary` blue, `link` blue, `linkOnDark` blueBright,
`focus` cyan, `highlight` white, the diff bands `diffAddBg` / `diffRemoveBg`,
and the field band's `fieldBg` / `fieldFg` / `fieldFaded`. Every value but the
diff bands and the field band is a named ANSI colour, so the terminal's own
palette decides how it looks; a component's own prop (`styles`, `color`,
`proseColors`, `tokenColors` …) still wins over it. The Markdown prose and
syntax defaults read from the same table, so no component spells a default
colour out on its own.

`linkInk(scheme)` (also exported) picks the link ink for the terminal's scheme:
`link` (blue) on a light ground, `linkOnDark` (blueBright) on a dark one, and
nothing on `'unknown'` — plain ANSI blue is about 2:1 on a dark theme, so the
bright variant is used there. `<Link>` and the link labels of `<Markdown>` take
it unless the caller names a colour. One difference on `'unknown'`: `<Link>`
leaves the ink to the surrounding text, while `<Markdown>`'s link label keeps
its static default (`blue`) — the pure layout behind it is not given the
scheme.
