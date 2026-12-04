// The worked case, as one scene: two base regions with their own render roots,
// a toast corner that accumulates pushed content, and a modal portaled out of
// the LEFT tree over a scrim.
//
// This file is the scene, not a host: `main.tsx` mounts it on a TtyBackend and
// `scene.spec.tsx` on a TestBackend. Only the backend and the toast source
// differ; every component, key binding and pixel is shared.
import React, { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  Box,
  DialogHost,
  FocusGroup,
  Portal,
  ScrollBox,
  ScrollList,
  Select,
  Text,
  TextInput,
  render,
  useInput,
  useSurfaceFocus,
  type Key,
  type RenderHandle,
  type SelectItem,
} from '@flowtty/react';
import type { Composer, OverlayHandle, Surface, SurfaceKey } from '@flowtty/compose';
import type { Backend } from '@flowtty/core';

/** The terminal area the scene lays itself out on. */
export interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

export interface BoardItem {
  readonly id: string;
  readonly label: string;
}

/** The LEFT board's rows: long enough that a wheel step visibly scrolls it. */
export const BOARD_ITEMS: readonly BoardItem[] = Array.from({ length: 30 }, (_, i) => ({
  id: `task-${i}`,
  label: `task-${String(i).padStart(2, '0')}`,
}));

/** The Select at the LEFT region's bottom edge (the pagination case). */
export const PAGE_SIZES: SelectItem<number>[] = [
  { value: 10, label: '10 rows' },
  { value: 20, label: '20 rows' },
  { value: 50, label: '50 rows' },
];

/**
 * The RIGHT zone's conversation: thirty lines, so the chat overflows the
 * 24-row half at the spec's size. Top-anchored (the default), a wheel that
 * leaked across the split would scroll it — which the isolation pin in
 * `scene.spec.tsx` must be able to see.
 */
export const CHAT_MESSAGES: readonly string[] = [
  'welcome to the chat',
  'the composer keeps roots apart',
  'tab crosses the split',
  ...Array.from({ length: 27 }, (_, i) => `chat line ${i + 4}`),
];

/** What the simulator's timer pushes into the corner, in order. */
export const TOAST_MESSAGES: readonly string[] = [
  'toast: board synced',
  'toast: chat online',
  'toast: index rebuilt',
  'toast: one new note',
];

/** A tiny external store: the spec pushes explicitly, the app from a timer. */
export interface ToastStore {
  push(text: string): void;
  get(): readonly string[];
  subscribe(listener: () => void): () => void;
}

export function createToastStore(limit = 4, initial: readonly string[] = []): ToastStore {
  let current: readonly string[] = initial.slice(-limit);
  const listeners = new Set<() => void>();
  return {
    push(text: string): void {
      current = [...current, text].slice(-limit);
      for (const listener of [...listeners]) listener();
    },
    get(): readonly string[] {
      return current;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const TOAST_MAX_WIDTH = 28;

// The LEFT half's geometry; the RIGHT half is the remainder so odd widths still
// tile the screen exactly.
function leftRect(screen: ScreenSize): { left: number; top: number; width: number; height: number } {
  return { left: 0, top: 0, width: Math.floor(screen.width / 2), height: screen.height };
}

function rightRect(screen: ScreenSize): { left: number; top: number; width: number; height: number } {
  const left = Math.floor(screen.width / 2);
  return { left, top: 0, width: screen.width - left, height: screen.height };
}

// The toast corner's anchor: its right edge hangs two cells off the screen's.
function toastRect(screen: ScreenSize): { left: number; top: number; width: number; height: number } {
  return { left: Math.max(0, screen.width - TOAST_MAX_WIDTH - 2), top: 1, width: 0, height: 0 };
}

// A rect overlay cannot size to its content, so the modal gets a fixed panel
// centered on the screen as it is WHEN THE MODAL OPENS.
function modalRect(screen: ScreenSize): { left: number; top: number; width: number; height: number } {
  const width = Math.min(48, Math.max(20, screen.width - 8));
  const height = Math.min(7, Math.max(5, screen.height - 4));
  return {
    left: Math.max(0, Math.floor((screen.width - width) / 2)),
    top: Math.max(0, Math.floor((screen.height - height) / 2)),
    width,
    height,
  };
}

interface LeftZoneProps {
  composer: Composer;
  surface: Surface;
  /** The screen as it is now — the modal centers on the one in force at open. */
  getScreen: () => ScreenSize;
}

/**
 * The LEFT root: a board list, the action line and the Select at the bottom
 * edge. The modal is opened by THIS tree (`composer.overlay` + `<Portal>`), so
 * the draft and the submit read this tree's state while the pixels land in the
 * overlay region.
 */
export function LeftZone({ composer, surface, getScreen }: LeftZoneProps): ReactNode {
  const [cursor, setCursor] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]!.value);
  const surfaceFocused = useSurfaceFocus();
  const [lastAction, setLastAction] = useState('(nothing sent yet)');
  const [modal, setModal] = useState<OverlayHandle | null>(null);
  const [draft, setDraft] = useState('');
  const selected = BOARD_ITEMS[cursor] ?? BOARD_ITEMS[0]!;

  // The overlay's lifetime follows this component's state. Closing the modal is
  // unmounting the portal; the entry leaves the composer's stack in the cleanup.
  useEffect(() => {
    if (modal === null) return;
    return () => modal.close();
  }, [modal]);

  const openCompose = (): void => {
    if (modal !== null) return;
    setDraft('');
    setModal(composer.overlay({
      opener: surface,
      claim: true,
      scrim: true,
      size: { kind: 'rect', rect: modalRect(getScreen()) },
    }));
  };

  const closeCompose = (): void => { setModal(null); };

  const submit = (value: string): void => {
    const note = value.trim() === '' ? '(empty note)' : value.trim();
    setLastAction(`sent "${note}" re: ${selected.label}`);
    setDraft('');
    closeCompose();
  };

  // Board navigation and the modal's opener live in this root. While the modal
  // is up the board is quiet: the field and the modal's own keys take over.
  useInput((key: Key) => {
    if (modal !== null) return;
    if (key.name === 'o') { openCompose(); return true; }
    if (key.name === 'j') {
      setCursor((current) => Math.min(BOARD_ITEMS.length - 1, current + 1));
      return true;
    }
    if (key.name === 'k') {
      setCursor((current) => Math.max(0, current - 1));
      return true;
    }
  });

  return (
    <Box flexDirection="column" width="100%" height="100%">
      <Box flexDirection="row" backgroundColor={surfaceFocused ? 'blue' : undefined}>
        <Text bold color={surfaceFocused ? 'white' : undefined}>BOARD</Text>
        <Text dim color={surfaceFocused ? 'white' : undefined}>{` · ${selected.label}`}</Text>
      </Box>
      {/* The Select's popup is a floating dialog of this root's own host. */}
      <DialogHost>
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <ScrollList
            flexGrow={1}
            flexShrink={1}
            items={BOARD_ITEMS}
            keyOf={(item: BoardItem) => item.id}
            scrollbar
            renderItem={(item: BoardItem, index: number) => (
              <Text inverse={index === cursor} bold={index === cursor}>
                {`${index === cursor ? '>' : ' '} ${item.label}`}
              </Text>
            )}
          />
          <Text dim>{`last: ${lastAction}`}</Text>
          <Select
            items={PAGE_SIZES}
            value={pageSize}
            onChange={setPageSize}
            // While the modal claims the keyboard the board is not the focus
            // owner; the field inside the modal is.
            isFocused={modal === null ? undefined : false}
            width="100%"
          />
        </Box>
      </DialogHost>
      {modal !== null ? (
        <Portal target={modal}>
          <ComposeModal
            selected={selected.label}
            value={draft}
            onChange={setDraft}
            onSubmit={submit}
            onClose={closeCompose}
          />
        </Portal>
      ) : null}
    </Box>
  );
}

interface ComposeModalProps {
  selected: string;
  value: string;
  onChange(value: string): void;
  onSubmit(value: string): void;
  onClose(): void;
}

// The portaled content. It is a child of the LEFT tree — its props, field state
// and submit callbacks all live there — but it lays out against the overlay.
function ComposeModal({ selected, value, onChange, onSubmit, onClose }: ComposeModalProps): ReactNode {
  useInput((key: Key) => {
    // A press on the claim's backdrop — the scrim or anything below it — is
    // this tree's event; the app decides that a click outside dismisses.
    if (key.name === 'mousedown' && key.button === 'left' && (key as SurfaceKey).backdrop === true) {
      onClose();
      return true;
    }
    if (key.name === 'escape') { onClose(); return true; }
    // The trapping surface the break-glass chord exists for: consume the
    // control chord so the composer can pair two presses and release the claim.
    if (key.ctrl && key.name === 'c') return true;
    if (key.meta && key.name === 'c') return true;
  });

  return (
    <Box
      border="round"
      borderTitle=" compose "
      flexDirection="column"
      width="100%"
      height="100%"
      paddingX={1}
    >
      <Text dim>{`re: ${selected}`}</Text>
      <FocusGroup>
        <TextInput
          value={value}
          onChange={onChange}
          onSubmit={onSubmit}
          width="100%"
        />
      </FocusGroup>
      <Text dim>enter sends · esc closes</Text>
      <Text dim>click outside dismisses</Text>
      <Text dim>Ctrl+C ×2 releases the claim · ×3 quits</Text>
    </Box>
  );
}

/**
 * The RIGHT root: the chat and its field. It shares no state with the board;
 * only the composer's focus ring crosses the split.
 */
export function RightZone(): ReactNode {
  const [draft, setDraft] = useState('');
  const surfaceFocused = useSurfaceFocus();
  return (
    <Box flexDirection="column" width="100%" height="100%">
      <Box flexDirection="row" backgroundColor={surfaceFocused ? 'blue' : undefined}>
        <Text bold color={surfaceFocused ? 'white' : undefined}>CHAT</Text>
        <Text dim color={surfaceFocused ? 'white' : undefined}> · right root</Text>
      </Box>
      <ScrollBox flexGrow={1} flexShrink={1}>
        {CHAT_MESSAGES.map((message, index) => (
          <Text key={message}>{`${index + 1}. ${message}`}</Text>
        ))}
      </ScrollBox>
      <FocusGroup>
        <TextInput value={draft} onChange={setDraft} width="100%" />
      </FocusGroup>
      <Text dim>{`draft: ${draft === '' ? '(empty)' : `"${draft}"`}`}</Text>
      <Text dim>Ctrl+C quits · Tab moves zones</Text>
    </Box>
  );
}

interface ToastCornerProps {
  toasts: ToastStore;
}

/** The toast corner's own root: a `fit` region that claims nothing. */
export function ToastCorner({ toasts }: ToastCornerProps): ReactNode {
  const items = useSyncExternalStore(toasts.subscribe, toasts.get);
  if (items.length === 0) return null;
  return (
    <Box flexDirection="column">
      {items.map((text, index) => (
        <Text key={`${index}:${text}`} color="yellow">{` ${text} `}</Text>
      ))}
    </Box>
  );
}

/** Everything `mountSimulator` gives its hosts. */
export interface SimulatorHost {
  readonly left: Surface;
  readonly right: Surface;
  readonly toast: Surface;
  readonly toasts: ToastStore;
  readonly roots: readonly RenderHandle[];
  dispose(): void;
}

/**
 * Mount the shared scene on a composer. The host supplies only what the scene
 * cannot know: where toasts come from, the composer, and the backend it runs
 * on — the scene listens to that backend's resizes itself and reflows (the
 * zones re-tile, the toast corner re-anchors, the modal reads the live screen),
 * so no host can forget to wire it.
 */
export async function mountSimulator(
  composer: Composer,
  backend: Backend,
  toasts: ToastStore,
): Promise<SimulatorHost> {
  let screen = backend.size();
  const left = composer.surface({ size: { kind: 'rect', rect: leftRect(screen) } });
  const right = composer.surface({ size: { kind: 'rect', rect: rightRect(screen) } });
  // The toast corner is a side layer: an unclaimed `fit` region created after
  // the zones, so it paints over them; it has its own root and no claim.
  const toast = composer.surface({
    size: { kind: 'fit', maxWidth: TOAST_MAX_WIDTH, maxHeight: 6 },
  });
  toast.move(toastRect(screen));

  // Reflow: what the terminal resize handler runs. Known limitation — an
  // overlay ignores `move()`, so a modal already open keeps its geometry
  // until it is reopened.
  const layout = (next: ScreenSize): void => {
    screen = next;
    left.move(leftRect(screen));
    right.move(rightRect(screen));
    toast.move(toastRect(screen));
  };
  const offResize = backend.onResize?.(() => layout(backend.size()));

  const roots: RenderHandle[] = [];
  roots.push(await render(<LeftZone composer={composer} surface={left} getScreen={() => screen} />, left, { selection: false }));
  roots.push(await render(<RightZone />, right, { selection: false }));
  roots.push(await render(<ToastCorner toasts={toasts} />, toast, { selection: false }));

  return {
    left,
    right,
    toast,
    toasts,
    roots,
    dispose(): void {
      for (const root of roots) root.unmount();
      offResize?.();
      composer.dispose();
    },
  };
}
