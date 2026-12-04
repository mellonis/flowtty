# Composing several roots

One `render()` owns one tree, one frame and one key fan-out. That is the right
shape for an app that lives in one screen. It is the wrong shape for a host that
embeds surfaces it did not author — a board beside a chat, a plugin's pane, a
modal opened by one pane while another keeps its own state and repaint cadence —
because every surface then has to be folded into the same tree.

`@flowtty/compose` makes the isolation real. Each surface is an ordinary flowtty
root with its own layout and commits; a **composer** gives each root a region of
one screen, paints their frames into one buffer, owns the terminal, and routes
input with one set of rules. The components and hooks never change: a region is
a `Backend`.

```bash
npm install @flowtty/compose
```

- [The pieces](#the-pieces)
- [A first composition](#a-first-composition)
- [Regions and sizing](#regions-and-sizing)
- [The stack](#the-stack)
- [Input](#input)
- [Focus](#focus)
- [Selection and copy](#selection-and-copy)
- [Screen-global writes](#screen-global-writes)
- [Recipes](#recipes)
- [Cleanup](#cleanup)

## The pieces

| | |
|---|---|
| **Region** | A rectangle of the screen given to one root: the size it lays out at, the clip it paints into, and the coordinate space its pointer events arrive in. |
| **Surface** | The `Backend` a region hands to `render()`. It is also the region's handle: `origin()`, `move(rect)`, and the screen-global writes below. |
| **Layer** | The stack order. Base regions form a band at the bottom; overlays sit above it. The composer owns the order; an app does not reorder regions. |
| **Overlay** | A region above the base band, opened from a surface and removed with `close()`. It may claim the keyboard and may dim what is below it. |
| **Portal** | A seam in a tree: a subtree lays out and paints into another surface instead of its own frame. Pixels move; state, context, `useInput` and error boundaries stay in the tree that opened the portal. |
| **Claim** | An overlay asking for the keyboard. It makes every entry strictly below it **inert**: those regions receive no keys and no pointer events. Nothing is muted inside their trees — they simply hear nothing. |
| **Scrim** | A compositor effect: dim the cells below an overlay. Only the composer has all the buffers and can do it. |

The framework never learns the words *modal*, *toast* or *dropdown*. They are
recipes built from these pieces, and their behaviour belongs to the app.

**A surface paints in layers: its own root's frame at the bottom, every portal
above it — and by the pixels.** A portal's frame replaces the cells of its
content bound (the rectangle it actually inked, empties trimmed) and leaves the
rest of the target's frame visible; several portals into one surface stack in
the order they were drawn. A click belongs to the tree whose pixels are there:
on a portal's cells it reaches the owner tree, in that tree's own frame
coordinates, while it reaches the surface's root as usual everywhere else. A
portal that unmounts takes its frame with it. The seam is optional — a target
without `attachLayer` is a single painter — see
[Writing a backend](writing-a-backend.md).

**The hit set is the paint set.** A surface that has not drawn a frame yet has
no pixels to be under and hears no clicks — between an `overlay()` and its
first paint the cells it covers are still the ones below. Fit works the same
way: the footprint a click can land on is the painted bound with the caps
applied, so the rows a fit region never grew into (below its `maxHeight`) are
nobody's.

## A first composition

```tsx
import { render } from '@flowtty/react';
import { createComposer } from '@flowtty/compose';
import { TtyBackend } from '@flowtty/tty-backend';

const outer = new TtyBackend(process.stdout, process.stdin, { mouse: true });
const { width, height } = outer.size();
const composer = createComposer(outer, {
  onCopy: ({ text, delivered }) => {
    // `delivered: false` is the cue for pbcopy / wl-copy / clip.exe.
  },
});

const left = composer.surface({
  size: { kind: 'rect', rect: { left: 0, top: 0, width: Math.floor(width / 2), height } },
});
const right = composer.surface({
  size: { kind: 'rect', rect: { left: Math.floor(width / 2), top: 0, width: width - Math.floor(width / 2), height } },
});

const board = await render(<Board />, left, { selection: false });
const chat = await render(<Chat />, right, { selection: false });
```

- **A surface is a backend.** `render(element, surface)` is the same call an app
  already makes; `useTerminalSize()` inside the root reports the region, and
  `useApp()`'s `bell` / `notify` / `copy` / `suspend` reach the outer terminal
  through the composer. Quitting (`useApp().exit`) is per root: the host decides
  when the whole composed screen goes away.
- **Pass `selection: false` to every root.** The composer owns the one selection
  over the composed screen (see [Selection and copy](#selection-and-copy));
  leaving selection on in a root would copy a region twice and could only ever
  see that region's cells.
- The composer calls the outer backend's `onKey` only while some root wants
  input, exactly as a single root does. With no `onKey` subscriber anywhere, the
  terminal stays cooked.
- Screen-global writes are forwarded in call order: one `bell`, one `notify`,
  one clipboard write per screen, never from inside `draw()`.

The worked case — two zones with independent roots, a toast corner, a centered
modal with a scrim and a backdrop click, focus traversal, wheel routing, the
break-glass — runs as `npm run compose-simulator`; the scene is
[`packages/examples/compose-simulator/scene.tsx`](../packages/examples/compose-simulator/scene.tsx).

`createComposer` options:

| | |
|---|---|
| `breakGlass` | Release a keyboard claim when the same control chord is consumed twice quickly. Default `true`. |
| `breakGlassMs` | The window for that pair. Default `400`. |
| `onCopy` | A composed drag finished: `{ text, delivered, source: 'selection' }`, once per gesture. |
| `onError` | A composer-level app callback — today `onCopy` — threw: `{ error, source: 'callback' }`. Without it the error goes to stderr. |

## Regions and sizing

`composer.surface({ size })` adds a base region at the top of the base band; a
newer base region paints over an older one. `size` is one of:

```tsx
// The composer assigns the geometry: a screen zone.
composer.surface({
  size: { kind: 'rect', rect: { left: 0, top: 0, width: 40, height: 24 } },
});

// The root sizes to its content, under caps: an overlay, a popup, a toast.
const toast = composer.surface({
  size: { kind: 'fit', maxWidth: 32, maxHeight: 6 },
});
toast.move({ left: width - 34, top: 1, width: 0, height: 0 });
```

- A **`rect`** region lays out at exactly that size. `move(rect)` moves it and,
  if the size changed, hands the root an `onResize` — its tree re-lays out. A
  terminal resize shrinks it to the remainder — what fits between its origin
  and the new edge — and it keeps the smaller size when the terminal grows
  back; call `move()` to ask for more.
- A **`fit`** region lays out at the available width with an unbounded height,
  then settles at the width of what it painted (capped by `maxWidth`) and the
  height it painted (capped by `maxHeight` and by the screen). The caps also
  respect where the region sits: near the right or bottom edge it settles no
  wider or taller than the cells between its origin and the edge, so it never
  settles into a region the composer will clip. `move(rect)` places it — its
  rect never sets the size — and the settled size re-settles against the room
  at the new origin, so a region moved against the edge shrinks to what fits
  there. A fit region measures again when its content, its placement, or the
  screen changes.
- A region never paints outside its clip: a buffer painted for an older, larger
  rect cannot spill into a neighbour.
- The outer terminal resizing is the composer's event. Every surface is told;
  roots whose own size changed re-lay out, and the screen is composed again.

An overlay's geometry is the spec it was opened with. `move()` is a no-op on an
overlay — `close()` it and open another to place it elsewhere.

## The stack

All overlays across all roots live in **one global stack**. What an overlay
claims reaches **downward only**: it can never displace or disturb anything
above it.

```tsx
const modal = composer.overlay({
  opener: boardSurface,          // the entry this one is inserted above
  claim: true,                   // the keyboard is this entry's
  scrim: true,                   // dim everything below it
  size: { kind: 'rect', rect: centered },
});
modal.close();                   // remove the entry and its claim
```

**Insertion is by lineage.** A new overlay enters just above the entry that
opened it:

- opened from a base region, it enters above the whole base band;
- opened from another overlay, it enters just above that overlay.

That gives a dialog opened from a dialog the right order (child over parent),
and it also means **a sibling opened later lands below an earlier one**. An
earlier host prompt keeps the top against an overlay a plugin opens later. If a
new overlay must sit above an existing one, open it from that overlay rather
than from the shared base region. The ordering is the policy; a host that wants
veto adds policy on top.

- An overlay does not steal keyboard focus when it opens. A claimed overlay
  hears every key regardless; an unclaimed one hears keys only after
  `composer.focus(overlay)` or after the tab ring reaches it.
- Closing an overlay releases its claim and hands focus back to the tree that
  opened it.
- The **scrim** is drawn by the composer under the overlay, screen-wide: the
  cells below keep their characters and colors and gain `dim`. It is a flag on
  a cell, never a second pass of opacity.

## Input

There are two axes, and they are never conflated.

**Keys follow the keyboard claim.** The topmost claimed entry is the keyboard
target. Everything strictly below it is inert — no keys, no pointer events, no
hover — because the composer withholds delivery, not because a tree was mutated.
A tree's own `inert`/`isActive` props remain the *inside-a-tree* mechanism, with
unchanged semantics. With no claim, keys go to the focused surface.

**Pointer events follow the pointer.** A press, release, drag, wheel or move
goes to the topmost region under the cursor, mapped into that region's
coordinate space. It may chain through the ancestry inside that root's tree; it
never reaches a neighbouring region.

**Hover follows the pointer too.** One tree holds the pointer at a time, as a
browser's hover lives on one element: a hover-move (`mousemove`) reaching a
tree other than the holder hands the hover off — the outgoing tree hears
`mouseleave` first (its `useInput` subscribers see it; for a composed tree
`mouseleave` means the pointer left *this tree's territory*, not the whole
screen). A claim activation pays that same leave to the tree it makes inert,
since nothing could reach it afterwards. A press, wheel or drag never moves
the hover — the core rule "a drag does not move the hover" holds across trees
too.

**The backdrop closes the pointer axis.** A pointer event on territory that is
not any region of the top claim — the scrim, or anything below the claim — goes
to the claiming entry as a **backdrop event**: the `Key` carries
`backdrop: true`, and the app decides whether a click there dismisses. Nothing
reaches what is below. A wheel over that territory is dropped; modality makes
everything below deaf, wheels included.

Outside a claim, a pointer outside every region is dropped. Entries **above** a
claim keep normal region delivery — a claim reaches downward only.

**Ctrl+C and Ctrl+Z fall through.** The key goes to the root holding the claim
(or the focused root); its handlers may consume it. Only when nobody does does
the outer backend's default fire: Ctrl+C / Ctrl+D exit, Ctrl+Z `suspend()` +
`SIGTSTP`. Roots under a claim are out of the chain: inert means they can
neither steal the key nor protect the terminal. `suspendKey: false` on the
backend stays the app's knob.

**The break-glass chord.** A third-party surface that consumes everything
(`consume: '*'`) can trap the terminal. Pressing the **same Ctrl- or
Meta-modified key twice** in quick succession releases the keyboard claim — the
key is still delivered to the claim, but its claim flag is cleared, so
everything below stops being inert and the next Ctrl+C exits normally. It is a
control chord, never a typed character: a fast typist inside a modal must not
release it by pressing a letter twice. Any other consumed key clears the
window. `breakGlass: false` turns it off; `breakGlassMs` sets the window. It is
`createComposer`'s option, alongside the backend's `suspendKey`.

**Clicks and keyboard focus are separate.** A pointer event goes to the region
under the pointer whatever the composer's keyboard focus is. A field inside the
pointer's region can take its own click-focus, but keyboard input still follows
the composer's focused entry until the app calls `composer.focus(surface)` — for
example from that region's click handler — or the tab ring moves there.

## Focus

There is one tab order for the composed screen, the way sequential focus
navigation works on a web page: the region order, then the order inside each
tree. Each tree contributes through the `FocusGroup` it already has.

```tsx
composer.focused;              // Surface | null — the input target, not a stack entry
composer.focus(rightSurface);  // give the keyboard to this surface
```

- A tree's outermost `<FocusGroup>` sets `loopFocus={false}` so Tab at its edge
  is left for the composer. Without that, the group wraps and consumes Tab
  inside its own tree, and focus never crosses the split. Inside the group Tab
  still moves and is consumed.
- A Tab no tree consumes advances the ring: one stop per tree, in region order.
  Shift-Tab walks back. A tree with a single focusable leaves Tab to the ring
  regardless of `loopFocus`.
- A claim confines the ring to its stack entry. Everything below is inert, so
  there is no next candidate to walk to. When the claim closes, focus returns
  to where it was.
- `composer.focused` is the **input target** of the focused entry. For a
  portaled overlay that is the opener's tree, because that tree owns the
  content and hears the input; it is `null` when there is no surface to focus.
- Focus follows removal: a closed overlay hands focus back to its opener; a
  root going away leaves the nearest live entry.

The trees know where the keyboard is. A surface reports its focus through the
same optional backend seam as `attachRenderer`: inside the tree `useFocus()` —
and so every component's focused look, the caret included — counts only while
its surface holds the keys, and `useSurfaceFocus()` gives the chrome around them
the same answer. Crossing the split — or closing a modal rendered into its own
surface; a portaled modal keeps its opener's tree focused — therefore blurs the
fields of the tree that lost the keyboard, with nothing to wire at the app
level:

```tsx
const focused = useSurfaceFocus(); // the chrome's answer, no plumbing
<Box backgroundColor={focused ? 'blue' : undefined}>…</Box>
```

The simulator's zone titles are that band.

## Selection and copy

The composed screen stays one text surface. The composer collects each root's
selection geometry after paint (`Backend.captureScopes`) and runs one selection
over the merged buffer.

- A drag that starts inside a `<Box selectionScope>` stays inside that scope,
  across region edges. The scope's `selectable={false}` cells are excluded.
- A drag that starts **outside every scope and outside a claim** copies the
  composed screen as one text, in visual line order, overlaid regions included:
  what is painted is what is copied.
- **A claim's floor holds on the selection axis too.** While a claim is active,
  a press on its backdrop territory is the claim's event, never the start of a
  screen selection of what the claim covers.
- The existing precedence rule carries across buffers: a region painted after a
  scope covers it for copy as well as paint; a region painted before a scope is
  behind it and cannot cut a hole in the scope's text.
- A selection drops when the text under it changes, the frame resizes, a new
  press happens, or a keystroke arrives — the same rules as a single root.
- Selection rides the key path: at least one region must be listening (a
  `useInput` or an `onClick` box), or the outer backend's keys are never
  subscribed and nothing selects.

A finished drag writes through the outer backend's `copy` and fires the
composer's `onCopy` once per gesture:

```tsx
import { spawn } from 'node:child_process';

createComposer(outer, {
  onCopy: ({ text, delivered }) => {
    if (delivered) return;                  // the terminal took it
    spawn(process.platform === 'darwin' ? 'pbcopy' : 'wl-copy')
      .stdin.end(text);
  },
});
```

`delivered: true` means the clipboard sequence was written, not that the
clipboard changed — no terminal answers that. `onCopy` fires either way, which is
what makes `false` a useful signal.

A composed copy is resolved before the same `mouseup` is routed on to the
surface, so `onCopy` runs first here. A throwing `onCopy` is caught and reported
through `onError` as `source: 'callback'` (or written to stderr without one),
and the `mouseup` still reaches the surface whose region was pressed. A drag is
still one gesture, one clipboard write, one event.

## Screen-global writes

`bell`, `notify`, `copy`, `printStatic`, `suspend` and `resume` are one screen's
writes, so a surface forwards them to the outer backend in call order. The same
rules hold as for any backend: one write, never from inside `draw()`, silent
after the surface is gone.

Composed mode targets the alt-screen backends. `<Static>` asks the outer backend
for `printStatic`; where it has none it does nothing. There is no per-root static
log — a root that wants a log keeps a `ScrollBox` in its region.

`useColorScheme()` and `<Link>` read the outer terminal through the surface, so
every root sees the same scheme and the same OSC 8 capability.

The frame counters stay process-wide this milestone: two roots in one composer
see each other's boxes in `onFrame`, just as two `render()` calls in one process
do. See [Frame stats](app.md#frame-stats).

## Recipes

### A modal

A centered region in a top layer, with a scrim, a keyboard claim and a portal
back into the tree that opened it. The draft and the submit stay in that tree;
only the pixels land in the overlay.

```tsx
function Board(props: {
  composer: Composer;
  surface: Surface;
  onSubmit(value: string): void;
}) {
  const { composer, surface } = props;
  const [modal, setModal] = useState<OverlayHandle | null>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (modal === null) return;
    return () => modal.close();
  }, [modal]);

  useInput((key) => {
    if (modal !== null) return;
    if (key.name === 'o') {
      setDraft('');
      setModal(composer.overlay({
        opener: surface,
        claim: true,
        scrim: true,
        size: { kind: 'rect', rect: { left: 10, top: 4, width: 40, height: 10 } },
      }));
      return true;
    }
  });

  return (
    <Box flexDirection="column" width="100%" height="100%">
      {/* the board's own content */}
      {modal !== null ? (
        <Portal target={modal}>
          <Confirm
            value={draft}
            onChange={setDraft}
            onSubmit={(value) => { props.onSubmit(value); setModal(null); }}
            onClose={() => setModal(null)}
          />
        </Portal>
      ) : null}
    </Box>
  );
}

function Confirm(props: { value: string; onChange(v: string): void; onSubmit(v: string): void; onClose(): void }) {
  useInput((key) => {
    // A press on the claim's backdrop — the scrim or anything below it — is
    // this tree's event; the app decides that it dismisses.
    if (key.name === 'mousedown' && key.button === 'left' && (key as SurfaceKey).backdrop === true) {
      props.onClose();
      return true;
    }
    if (key.name === 'escape') { props.onClose(); return true; }
  });
  // …a field, a submit button, the props are the opener tree's state
}
```

Because the content is portaled, the overlay has no render root of its own and
its input resolves to the opener's tree — which is why the `useInput` above sees
the backdrop click. A second modal opened from `Confirm` uses `opener: modal`
(not `surface`), which places it just above its parent.

### A toast corner

A small `fit` region with its own root, pushed content, and no claim. It joins
the base band after the zones, so it paints over them and below every overlay.
It is a region like any other and therefore one stop in the tab ring.

```tsx
const toast = composer.surface({ size: { kind: 'fit', maxWidth: 32, maxHeight: 6 } });
toast.move({ left: width - 34, top: 1, width: 0, height: 0 });
const toastRoot = await render(<Toasts store={toasts} />, toast, { selection: false });

function Toasts({ store }: { store: ToastStore }) {
  const items = useSyncExternalStore(store.subscribe, store.get);
  return (
    <Box flexDirection="column">
      {items.map((text) => <Text key={text} color="yellow">{` ${text} `}</Text>)}
    </Box>
  );
}
```

The store lives with the app; a timer, a finished job or another root pushes to
it. The region grows and shrinks to what is painted, never past the caps.

### A dropdown

A portal into a region placed where the field has room — the region is the
clip, the portal is the escape from the field's own layout box. The popup is
not a second tree: its state, items and `onPick` stay with the field.

```tsx
const popup = composer.overlay({
  opener: fieldSurface,
  // An overlay's geometry is its spec; place it under the field.
  size: { kind: 'rect', rect: { left: fieldX, top: fieldY + 1, width: 24, height: 6 } },
});
composer.focus(popup);      // an unclaimed overlay needs focus to hear keys

// in the field's tree:
<Portal target={popup}>
  <Menu items={items} onPick={(v) => { choose(v); popup.close(); }} />
</Portal>
```

Pointer events over the popup go to it (its pixels are its own region), and
because the content is portaled they arrive in the field's tree. Add
`claim: true` only if the popup should make everything below inert; a dropdown
that lets the rest of the screen stay live does not.

## Cleanup

Overlays close with `close()` (the owner component's effect usually does it);
roots unmount with their render handles. The composer then stops composing:

```tsx
board.unmount();
chat.unmount();
toastRoot.unmount();
composer.dispose();   // detaches every surface; it never touches the outer backend
outer.dispose();      // the terminal is the app's to restore
```

`composer.dispose()` is idempotent. Surfaces disposed after it are already
quiet: their writes are no-ops and their roots' later unmount does not throw.

### Quitting

`useApp().exit()` is **per root**: it unmounts the tree the handler lives in and
disposes that root's surface — on a composed screen one region simply goes
away, while every other root keeps running. That is what a single-render app
calls "quit", and it is the wrong shape for a composed one.

A multi-root app quits from the host, not from inside a tree: keep a quit
promise beside the composer (a key rule resolves it), await it, then unmount
every root and dispose the composer and the outer backend — the cleanup above,
in one place. Roots stay individually disposable for their own lifecycle (a
window closing), and `exit()` remains the way such a leaf says "I am done".
