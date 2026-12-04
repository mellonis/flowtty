import { Buffer } from '../cells.js';
import { NAMED_KEYS, type Key, type MouseButton } from '../keys.js';
import type { Backend } from '../backend.js';
import { UNKNOWN_COLOR_SCHEME, type ColorScheme, type TerminalColorScheme } from '../colorScheme.js';

// Common guesses, mapped to the name the decoder actually produces.
const KEY_NAME_HINTS: Record<string, string> = {
  space: ' ', enter: 'return', esc: 'escape', del: 'delete', ins: 'insert',
  pgup: 'pageup', pgdn: 'pagedown', pgdown: 'pagedown', bs: 'backspace',
};

function assertRealKeyName(name: string): void {
  // One code point = a printable key; csi-* = the parser's name for an unknown sequence.
  if ([...name].length === 1 || name.startsWith('csi-')) return;
  if ((NAMED_KEYS as readonly string[]).includes(name)) return;
  const hint = KEY_NAME_HINTS[name.toLowerCase()];
  throw new Error(
    `TestBackend.press: '${name}' is not a key name any terminal produces`
    + (hint !== undefined ? ` — use '${hint}'.` : `. A printable key is named by its character (':' not 'colon'); named keys: ${NAMED_KEYS.join(', ')}.`),
  );
}

export class TestBackend implements Backend {
  frames: string[] = [];
  /** How many times the app rang the bell. Nothing is written anywhere. */
  bells: number = 0;
  /** Every notification the app posted, in order — `body` absent when it was. */
  notifications: { title: string; body?: string }[] = [];
  /** Every text the app copied, in order. Nothing is written anywhere. */
  clipboard: string[] = [];
  /**
   * Whether `copy()` succeeds. Set it to `false` to stand in for a terminal
   * without OSC 52 (Apple Terminal, say) and exercise the app's own fallback:
   * `onCopy` still fires, with `delivered: false`.
   */
  clipboardAvailable: boolean = true;
  /** Whether the app has handed the terminal over (`suspend()` without a
   *  `resume()` yet). Nothing is written anywhere. */
  suspended: boolean = false;
  /** How many times the app suspended. */
  suspensions: number = 0;
  private buffers: Buffer[] = [];
  private readonly subscribers = new Set<(key: Key) => unknown>();
  private scheme: TerminalColorScheme = UNKNOWN_COLOR_SCHEME;
  private readonly schemeSubscribers = new Set<(scheme: TerminalColorScheme) => void>();
  private readonly resizeSubscribers = new Set<() => void>();

  constructor(
    private cols = 40,
    private rows = 10,
  ) {}

  size(): { width: number; height: number } {
    return { width: this.cols, height: this.rows };
  }

  /**
   * Stand in for the terminal being resized: change what `size()` reports and
   * tell the `onResize` subscribers afterwards, so a handler always reads the
   * new dimensions. Resizing to the same size is not an event.
   */
  resize(cols: number, rows: number): void {
    if (cols === this.cols && rows === this.rows) return;
    this.cols = cols;
    this.rows = rows;
    for (const handler of [...this.resizeSubscribers]) handler();
  }

  onResize(handler: () => void): () => void {
    this.resizeSubscribers.add(handler);
    return () => { this.resizeSubscribers.delete(handler); };
  }

  draw(buffer: Buffer): void {
    this.frames.push(buffer.toString());
    this.buffers.push(buffer);
  }

  get lastFrame(): string {
    return this.frames[this.frames.length - 1] ?? '';
  }

  get lastBuffer(): Buffer | null {
    return this.buffers[this.buffers.length - 1] ?? null;
  }

  onKey(handler: (key: Key) => unknown): () => void {
    this.subscribers.add(handler);
    return () => { this.subscribers.delete(handler); };
  }

  /**
   * Synchronously deliver one Key to every subscriber, and return whether one
   * of them consumed it (returned `true`) — the same answer a TTY backend acts
   * on to skip its Ctrl+C / Ctrl+Z default. Throws on a name no terminal can
   * produce (`'space'`, `'enter'`): a test that presses such a key exercises a
   * branch real input never reaches, and would pass anyway.
   */
  press(key: Partial<Key> & { name: string }): boolean {
    assertRealKeyName(key.name);
    const k: Key = {
      ...(key.text !== undefined ? { text: key.text } : {}),
      ...(key.x !== undefined ? { x: key.x } : {}),
      ...(key.y !== undefined ? { y: key.y } : {}),
      ...(key.button !== undefined ? { button: key.button } : {}),
      ...(key.clicks !== undefined ? { clicks: key.clicks } : {}),
      ...(key.count !== undefined ? { count: key.count } : {}),
      sequence: key.sequence ?? '',
      ctrl: key.ctrl ?? false,
      meta: key.meta ?? false,
      shift: key.shift ?? false,
      name: key.name,
    };
    let consumed = false;
    for (const h of [...this.subscribers]) if (h(k) === true) consumed = true;
    return consumed;
  }

  /** Emit one Key per character; printable chars only. */
  type(text: string): void {
    for (const ch of text) this.press({ name: ch, sequence: ch });
  }

  /** Deliver `text` as ONE 'paste' key — what a TTY backend emits for a bracketed paste. */
  paste(text: string): void {
    this.press({ name: 'paste', text: text.replace(/\r\n?/g, '\n') });
  }

  /** Count a bell instead of writing one. */
  bell(): void {
    this.bells += 1;
  }

  /** Record a notification instead of posting one. The text is kept exactly as
   *  the app passed it — sanitizing is a TTY backend's job, and a test wants to
   *  see what the app asked for. */
  notify(title: string, body?: string): void {
    this.notifications.push(body === undefined ? { title } : { title, body });
  }

  /** Record a copy instead of making one. The text is kept exactly as the app
   *  passed it — encoding and the size cap are a TTY backend's job, and a test
   *  wants to see what the app asked for. Reports whatever
   *  `clipboardAvailable` says; an empty text is refused, as a TTY backend
   *  refuses it (there is nothing to put anywhere). */
  copy(text: string): boolean {
    if (!this.clipboardAvailable || text === '') return false;
    this.clipboard.push(text);
    return true;
  }

  /** Record a hand-over instead of leaving any screen. */
  suspend(): void {
    if (this.suspended) return;
    this.suspended = true;
    this.suspensions += 1;
  }

  /** Record the return. */
  resume(): void {
    this.suspended = false;
  }

  /**
   * Deliver a mouse-wheel key at cell (x, y) — what a TTY backend with `mouse`
   * on emits. `count` is the number of notches it stands for: a TTY backend
   * hands a flick over as one key with the run length. Default 1.
   */
  wheel(direction: 'up' | 'down', x = 0, y = 0, count = 1): void {
    this.press({ name: direction === 'up' ? 'wheelup' : 'wheeldown', x, y, count });
  }

  /**
   * Deliver one mouse button event at cell (x, y) — a press, one step of a drag,
   * a release, motion with no button held, or the pointer leaving the window.
   * `button` defaults to 'left'; a drag is a run of `'drag'` calls between a
   * `'down'` and an `'up'`, which is how a terminal reports one. `clicks` on a
   * `'down'` is the press count a TTY backend would have counted: 2 for a
   * double-click, 3 for a triple. Default 1. `'leave'` carries no `x` / `y`.
   */
  mouse(
    kind: 'down' | 'drag' | 'up' | 'move' | 'leave',
    x = 0,
    y = 0,
    options: { button?: MouseButton; shift?: boolean; meta?: boolean; ctrl?: boolean; clicks?: number } = {},
  ): void {
    const mods = { shift: options.shift ?? false, meta: options.meta ?? false, ctrl: options.ctrl ?? false };
    if (kind === 'leave') { this.press({ name: 'mouseleave', ...mods }); return; }
    if (kind === 'move') { this.press({ name: 'mousemove', x, y, ...mods }); return; }
    this.press({
      name: kind === 'down' ? 'mousedown' : kind === 'drag' ? 'mousedrag' : 'mouseup',
      button: options.button ?? 'left',
      ...(kind === 'down' ? { clicks: options.clicks ?? 1 } : {}),
      x,
      y,
      ...mods,
    });
  }

  /** The scheme a test last set — `'unknown'` until it does, as in a terminal
   *  that never answers. */
  colorScheme(): TerminalColorScheme {
    return this.scheme;
  }

  onColorScheme(handler: (scheme: TerminalColorScheme) => void): () => void {
    this.schemeSubscribers.add(handler);
    return () => { this.schemeSubscribers.delete(handler); };
  }

  /**
   * Stand in for the terminal answering, or switching: set the scheme (and the
   * background it reported, if the test cares) and tell every subscriber —
   * `useColorScheme()` re-renders. Setting what is already set tells no one,
   * as a TTY backend tells no one about an unchanged reply.
   */
  setColorScheme(scheme: ColorScheme, background?: string): void {
    const next: TerminalColorScheme = background === undefined ? { scheme } : { scheme, background };
    if (next.scheme === this.scheme.scheme && next.background === this.scheme.background) return;
    this.scheme = next;
    for (const h of [...this.schemeSubscribers]) h(next);
  }

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  dispose(): void {}
}
