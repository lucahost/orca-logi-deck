import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import {
  DeckController,
  HoldGestures,
  KeyTheme,
  MappingStore,
  deckLayout,
  doctorInfo,
  runChecks,
  spinnerAdvances,
  tmuxMissingVars,
  type DeckHostInfo,
  type DoctorFacts,
  type SlotSettings,
  type SlotStorage,
  type SlotView,
} from '@orca-agent-deck/core';
import {
  BridgeServer,
  BridgeStatusFeed,
  PROTOCOL_VERSION,
  PluginInstallProbe,
  BridgedAdapter,
  deckDataDir,
} from '@orca-agent-deck/adapter-bridge';
import { makeExec, resolveOrcaBinCached, type ResolvedBin } from '@orca-agent-deck/adapter-cli';
import {
  RuntimeClient,
  RuntimeUnavailableError,
  createRuntimeAdapter,
  openPluginPanel,
} from '@orca-agent-deck/adapter-runtime';
import { makeRaiser } from '@orca-agent-deck/window-raiser';
import { ChatAndBotAdapter } from './chat-bot-adapter.ts';
import { BotFolderController } from './folder-controller.ts';
import { renderMxAttentionKey, renderMxPaneKey, renderMxStatusKey } from './mx-renderer.ts';

// ---------------------------------------------------------------------------
// NDJSON IPC on stdout / stdin (keeps stdout strictly for structured messages)
// ---------------------------------------------------------------------------
const rawStdoutWrite = process.stdout.write.bind(process.stdout);

type OutMessage =
  | { type: 'ready'; cols: number; rows: number; keyCount: number }
  | { type: 'image'; key: string; svg: string }
  | { type: 'folderLayout'; actions: string[] }
  | { type: 'folderClose' }
  | { type: 'appearance'; keyTheme: KeyTheme; highContrast: boolean }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string };

function emit(msg: OutMessage): void {
  try {
    rawStdoutWrite(`${JSON.stringify(msg)}\n`);
  } catch {
    // Parent pipe closed; host watcher / stdin end will shut down cleanly.
  }
}

const log = {
  info: (message: string) => emit({ type: 'log', level: 'info', message }),
  warn: (message: string) => emit({ type: 'log', level: 'warn', message }),
  error: (message: string) => emit({ type: 'log', level: 'error', message }),
};

// Redirect accidental console output away from stdout so NDJSON framing stays intact.
console.log = (...args: unknown[]) => log.info(args.map(String).join(' '));
console.info = (...args: unknown[]) => log.info(args.map(String).join(' '));
console.warn = (...args: unknown[]) => log.warn(args.map(String).join(' '));
console.error = (...args: unknown[]) => log.error(args.map(String).join(' '));

const logFailure = (what: string) => (e: unknown) =>
  log.warn(`${what} failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);

// ---------------------------------------------------------------------------
// MX Creative Keypad 3x3 layout (keys 1..9)
// ---------------------------------------------------------------------------
const COLS = 3;
const ROWS = 3;
const KEY_COUNT = COLS * ROWS;
const DEVICE_ID = 'logi-mx-creative-keypad';
const MODEL_NAME = 'Logi MX Creative Keypad';
const PANEL_ID = 'deck';

const slotIdOfKey = (key: number): string => `mx-slot-${key}`;
const keyOfSlotId = (slot: string): number | null => {
  const m = /^mx-slot-(\d+)$/.exec(slot);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= KEY_COUNT ? n : null;
};

const ALL_KEYS = Array.from({ length: KEY_COUNT }, (_, i) => i + 1);
const ALL_SLOTS = ALL_KEYS.map(slotIdOfKey);

// ---------------------------------------------------------------------------
// File-backed slot mappings (~/.orca-deck/mappings.json) & appearance settings
// ---------------------------------------------------------------------------
type Slots = Record<string, SlotSettings>;

function isPrivateRegularFile(filePath: string): boolean {
  try {
    const st = lstatSync(filePath);
    if (!st.isFile()) return false;
    if (process.platform !== 'win32') {
      return st.uid === process.getuid?.() && (st.mode & 0o077) === 0;
    }
    return true;
  } catch {
    return false;
  }
}

function writePrivateJson(filePath: string, payload: unknown): void {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(payload), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, filePath);
}

class FileSlotStorage implements SlotStorage {
  private readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  load(): Slots {
    try {
      if (!isPrivateRegularFile(this.path)) return {};
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as { v?: unknown; slots?: unknown };
      if (raw.v !== 1 || typeof raw.slots !== 'object' || raw.slots === null) return {};
      return raw.slots as Slots;
    } catch {
      return {};
    }
  }

  save(slots: Slots): void {
    try {
      writePrivateJson(this.path, { v: 1, slots });
    } catch (e) {
      log.warn(`mappings: could not write ${this.path}: ${String(e)}`);
    }
  }
}

interface AppearanceState {
  keyTheme: KeyTheme;
  highContrast: boolean;
}

const VALID_THEMES = new Set<string>([KeyTheme.Classic, KeyTheme.Graphite, KeyTheme.Jewel]);
const THEME_CYCLE: readonly KeyTheme[] = [KeyTheme.Graphite, KeyTheme.Jewel, KeyTheme.Classic];
const settingsPath = join(deckDataDir(), 'logi-settings.json');

function loadAppearance(): AppearanceState {
  try {
    if (!isPrivateRegularFile(settingsPath)) {
      return { keyTheme: KeyTheme.Graphite, highContrast: false };
    }
    const raw = JSON.parse(readFileSync(settingsPath, 'utf8')) as {
      keyTheme?: unknown;
      highContrast?: unknown;
    };
    const keyTheme =
      typeof raw.keyTheme === 'string' && VALID_THEMES.has(raw.keyTheme)
        ? (raw.keyTheme as KeyTheme)
        : KeyTheme.Graphite;
    return { keyTheme, highContrast: raw.highContrast === true };
  } catch {
    return { keyTheme: KeyTheme.Graphite, highContrast: false };
  }
}

let appearanceState: AppearanceState = loadAppearance();

function saveAppearance(next: Partial<AppearanceState>): boolean {
  const keyTheme =
    next.keyTheme && VALID_THEMES.has(next.keyTheme) ? next.keyTheme : appearanceState.keyTheme;
  const highContrast =
    typeof next.highContrast === 'boolean' ? next.highContrast : appearanceState.highContrast;
  const changed =
    keyTheme !== appearanceState.keyTheme || highContrast !== appearanceState.highContrast;
  appearanceState = { keyTheme, highContrast };
  try {
    writePrivateJson(settingsPath, appearanceState);
  } catch (e) {
    log.warn(`settings: could not write ${settingsPath}: ${String(e)}`);
  }
  emit({ type: 'appearance', ...appearanceState });
  return changed;
}

// ---------------------------------------------------------------------------
// Core Orca stack: RuntimeClient + CliAdapter + BridgeServer + DeckController
// ---------------------------------------------------------------------------
const runtime = new RuntimeClient();
const raiser = makeRaiser();

const raise = async () => {
  const r = await raiser.raise();
  log.info(`raise ok=${r.ok} ms=${r.ms}${r.error ? ` error=${r.error}` : ''}`);
};

const deckInfo = () => ({
  connected: true,
  devices: [{ model: MODEL_NAME, keys: KEY_COUNT }],
});

const bridgeServer = new BridgeServer({
  deck: deckInfo,
  log: (m) => log.info(m),
});
const statusFeed = new BridgeStatusFeed(bridgeServer);
let bridgeStarted = false;

const installProbe = new PluginInstallProbe((args) => makeExec()(args));
const OUTDATED_MS = 90_000;

type OrcaPluginState = 'connected' | 'asleep' | 'missing' | 'outdated';

function orcaPluginState(): OrcaPluginState | null {
  if (!bridgeStarted) return null;
  if (statusFeed.connected) return 'connected';
  if (bridgeServer.outdatedPeerAt && Date.now() - bridgeServer.outdatedPeerAt < OUTDATED_MS) {
    return 'outdated';
  }
  if (statusFeed.hasBridge) return 'asleep';
  void installProbe.refresh();
  if (installProbe.installed === null) return null;
  return installProbe.installed ? 'asleep' : 'missing';
}

const store = new MappingStore(new FileSlotStorage(join(deckDataDir(), 'mappings.json')));
for (const d of store.dedupedOnLoad) {
  log.info(
    `mappings: pane ${d.paneKey} was on ${d.removed.length + 1} keys, kept the newest (${d.removed.length} cleared)`,
  );
}

const orca = createRuntimeAdapter({
  client: runtime,
  fallback: makeExec(),
  onFallback: (r) => log.warn(`runtime socket unusable, using CLI: ${r}`),
  onRecover: () => log.info('runtime socket back, CLI fallback off'),
});
orca.revealLocal = process.platform === 'win32';
orca.diag = (m) => log.info(m);

const orcaWithBots = new ChatAndBotAdapter(
  new BridgedAdapter(orca, statusFeed),
  runtime,
  (m) => log.info(m),
);
const deck = new DeckController(orcaWithBots, store, raise);
deck.diag = (m) => log.info(m);

// Bind each MX slot to its 3x3 coordinate so reinstalls/host switches preserve mappings.
const liveSet = new Set(ALL_SLOTS);
for (const k of ALL_KEYS) {
  const col = (k - 1) % COLS;
  const row = Math.floor((k - 1) / COLS);
  deck.locateSlot(slotIdOfKey(k), { device: DEVICE_ID, column: col, row }, liveSet);
}

// ---------------------------------------------------------------------------
// Doctor / Status key helpers
// ---------------------------------------------------------------------------
let resolvedBin: ResolvedBin | undefined;
void resolveOrcaBinCached().then((b) => (resolvedBin = b));

const TMUX_BIN = ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux'].find((p) =>
  existsSync(p),
);
const TMUX_TTL_MS = 60_000;
let tmuxCache: { missing: string[] | null; at: number } = { missing: null, at: 0 };

function readTmux(): Promise<void> {
  if (!TMUX_BIN) return Promise.resolve();
  return new Promise((done) =>
    execFile(
      TMUX_BIN,
      ['show-options', '-g', 'update-environment'],
      { timeout: 2000 },
      (err, out) => {
        tmuxCache = { missing: err ? null : tmuxMissingVars(out), at: Date.now() };
        done();
      },
    ),
  );
}

const hostInfo: DeckHostInfo = {
  os: process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux',
  host: 'elgato', // Known-good host enum value for doctor checks
  version: 'Logi Options+',
  basis: 'none',
};

function doctorFacts(): DoctorFacts {
  if (Date.now() - tmuxCache.at > TMUX_TTL_MS) {
    tmuxCache.at = Date.now();
    void readTmux();
  }
  const o = deck.overview();
  return {
    orcaRunning: o.mode !== 'down',
    orcaVersion: o.version,
    orcaUnsupported: o.unsupported,
    orcaResponseBad: o.badResponse,
    binSource: resolvedBin?.source ?? null,
    binReason: resolvedBin?.reason,
    liveLink: o.mode === 'down' ? null : o.fast ? 'socket' : 'cli',
    hostsDown: o.mode === 'down' ? null : o.hostsDownNames,
    mappedSlots: deck.mappedSlotCount(),
    orcaPlugin: orcaPluginState(),
    orcaPluginVersion: bridgeServer.connection?.pluginVersion ?? null,
    tmuxMissing: tmuxCache.missing,
    host: hostInfo,
    nodeVersion: process.version,
  };
}

// ---------------------------------------------------------------------------
// Key state, SVG rendering & diff-emitting
// ---------------------------------------------------------------------------
const views = new Map<string, SlotView>();
const hints = new Map<string, { text: string; until: number }>();
const lastSentSvg = new Map<string, string>();
let tick = 0;
let spin = 0;

function emitSvgIfChanged(key: string, svg: string): void {
  if (lastSentSvg.get(key) === svg) return;
  lastSentSvg.set(key, svg);
  emit({ type: 'image', key, svg });
}

function repaintPaneKeys(): void {
  const now = Date.now();
  let working = 0;
  for (const slot of ALL_SLOTS) {
    if (views.get(slot)?.state === 'working') working++;
  }
  if (spinnerAdvances(tick, working)) spin++;

  for (const k of ALL_KEYS) {
    const slot = slotIdOfKey(k);
    const v = views.get(slot);
    if (!v) continue;
    const hint = hints.get(slot);
    if (hint && hint.until <= now) hints.delete(slot);
    const activeHint = hint && hint.until > now && hint.text ? hint.text : undefined;
    const paneKey = deck.slotConfig(slot).paneKey;
    const botMeta = paneKey ? orcaWithBots.botMetaByPane.get(paneKey) : undefined;
    const svg = renderMxPaneKey({
      keyNumber: k,
      view: v,
      botMeta,
      theme: appearanceState.keyTheme,
      highContrast: appearanceState.highContrast,
      spin,
      hint: activeHint,
    });
    emitSvgIfChanged(`pane:${k}`, svg);
  }
}

function repaintInfoKeys(): void {
  const o = deck.overview();
  const orcaDown = o.mode === 'down' || o.unsupported || o.badResponse;

  emitSvgIfChanged(
    'attention',
    renderMxAttentionKey(
      o.urgent,
      o.finished,
      orcaDown,
      appearanceState.keyTheme,
      appearanceState.highContrast,
    ),
  );

  const statusModel = doctorInfo(runChecks(doctorFacts()), {
    mode: o.mode === 'live' ? 'live' : 'degraded',
    version: o.version,
    hostsDown: o.hostsDown,
    orcaPlugin: orcaPluginState(),
  });

  emitSvgIfChanged(
    'status',
    renderMxStatusKey(statusModel, appearanceState.keyTheme, appearanceState.highContrast),
  );
}

function isAnimating(): boolean {
  if (hints.size > 0) return true;
  for (const slot of ALL_SLOTS) {
    if (views.get(slot)?.state === 'working') return true;
  }
  return false;
}

let refreshRunning: Promise<void> | null = null;
let refreshAgain = false;

function refreshAll(): Promise<void> {
  if (refreshRunning) {
    refreshAgain = true;
    return refreshRunning;
  }
  refreshRunning = (async () => {
    try {
      do {
        refreshAgain = false;
        const nextViews = await deck.refresh(ALL_SLOTS);
        for (const [id, v] of nextViews) views.set(id, v);
        repaintPaneKeys();
        repaintInfoKeys();
        folderController.tick(spin);
      } while (refreshAgain);
    } catch (e) {
      logFailure('refresh')(e);
    } finally {
      refreshRunning = null;
    }
  })();
  return refreshRunning;
}

// ---------------------------------------------------------------------------
// Orca sidebar panel coordination (Bridge v2)
// ---------------------------------------------------------------------------
let panelSelecting = false;
let panelSelectAt = 0;
const PANEL_SELECT_TTL_MS = 1500;
const HOLD_WAIT_MS = 1500;
const HINT_MS = 3000;

const holdWaits = new Map<string, (action: 'hidden' | 'show') => void>();

function askHold(key: number): Promise<'hidden' | 'show'> {
  const requestId = randomUUID();
  return new Promise((resolve) => {
    const done = (action: 'hidden' | 'show') => {
      clearTimeout(timer);
      holdWaits.delete(requestId);
      resolve(action);
    };
    const timer = setTimeout(() => done('show'), HOLD_WAIT_MS);
    holdWaits.set(requestId, done);
    if (!bridgeServer.send({ v: PROTOCOL_VERSION, type: 'holdKey', requestId, key })) {
      done('show');
    }
  });
}

async function openOrTogglePanel(key: number): Promise<boolean | 'hidden'> {
  if ((await askHold(key)) === 'hidden') return 'hidden';
  try {
    await openPluginPanel(runtime, PANEL_ID);
    const sent = bridgeServer.send({ v: PROTOCOL_VERSION, type: 'keyPicked', key });
    if (!sent) {
      log.warn('open panel: Orca plugin is not connected to select key');
    }
    return true;
  } catch (e) {
    log.warn(`open panel: ${e instanceof RuntimeUnavailableError ? 'unavailable' : 'refused'}`);
    return false;
  }
}

function buildDeckState() {
  const keys = ALL_KEYS.map((k) => {
    const v = views.get(slotIdOfKey(k));
    const mapped = !!v && v.state !== 'unmapped';
    return {
      key: k,
      label: mapped ? v.label : '',
      state: v?.state ?? 'unmapped',
      mapped,
    };
  });
  const layout = deckLayout(
    COLS,
    ROWS,
    ALL_KEYS.map((k) => ({
      kind: 'pane' as const,
      coordinates: { column: (k - 1) % COLS, row: Math.floor((k - 1) / COLS) },
    })),
  );
  return {
    connected: true,
    model: MODEL_NAME,
    cols: COLS,
    rows: ROWS,
    keys,
    layout,
    panes: deck.panelPanes((slot) => keyOfSlotId(slot)),
    attention: { urgent: deck.overview().urgent },
    appearance: { ...appearanceState },
  };
}

let lastDeckSig = '';
function pushDeck(force = false): void {
  const state = buildDeckState();
  const sig = JSON.stringify(state);
  if (!force && sig === lastDeckSig) return;
  if (bridgeServer.send({ v: PROTOCOL_VERSION, type: 'deckState', ...state })) {
    lastDeckSig = sig;
  }
}

bridgeServer.on('hello', () => {
  panelSelecting = false;
  lastDeckSig = '';
  pushDeck(true);
});

bridgeServer.on('disconnect', () => {
  panelSelecting = false;
});

bridgeServer.on('message', (m) => {
  if (m.type === 'requestDeck') {
    pushDeck(true);
    return;
  }
  if (m.type === 'holdResult') {
    holdWaits.get(m.requestId)?.(m.action);
    return;
  }
  if (m.type === 'setAppearance') {
    saveAppearance({ keyTheme: m.keyTheme });
    repaintPaneKeys();
    repaintInfoKeys();
    pushDeck(true);
    return;
  }
  if (m.type === 'panelSelect') {
    panelSelecting = m.on;
    panelSelectAt = Date.now();
    return;
  }
  if (m.type === 'openPanel') {
    const { requestId } = m;
    void openPluginPanel(runtime, m.panelId)
      .then(() => ({ ok: true as const }))
      .catch((e: unknown) => {
        const reason: 'unavailable' | 'refused' =
          e instanceof RuntimeUnavailableError ? 'unavailable' : 'refused';
        log.warn(`open panel: ${reason}`);
        return { ok: false as const, reason };
      })
      .then((r) =>
        bridgeServer.send({ v: PROTOCOL_VERSION, type: 'openPanelResult', requestId, ...r }),
      );
    return;
  }
  if (m.type !== 'assignKey' && m.type !== 'unmapKey') return;
  const { requestId } = m;
  void (async () => {
    const slot = m.key >= 1 && m.key <= KEY_COUNT ? slotIdOfKey(m.key) : null;
    const r =
      m.type === 'assignKey'
        ? await deck.assignPane(slot, m.replace, true, m.paneKey ?? null, m.hostId ?? null)
        : deck.unmapSlot(slot);
    bridgeServer.send({
      v: PROTOCOL_VERSION,
      type: 'assignResult',
      requestId,
      ...(r.ok
        ? { ok: true as const, key: m.key, action: r.action }
        : { ok: false as const, reason: r.reason }),
    });
    await refreshAll();
    pushDeck(true);
  })().catch(logFailure('bridge request'));
});

statusFeed.onChange(() => {
  void refreshAll();
});

// ---------------------------------------------------------------------------
// Button gestures (tap = focus/pick, hold = open/toggle Orca panel)
// ---------------------------------------------------------------------------
const heldByNativeLongPress = new Set<string>();

async function handleHold(slot: string): Promise<void> {
  const key = keyOfSlotId(slot);
  if (key === null) return;
  const t0 = Date.now();
  const opened = await openOrTogglePanel(key);
  if (opened === true) await raise().catch(() => {});
  log.info(
    `hold key=${key} -> ${opened === 'hidden' ? 'sidebar hidden' : opened ? 'panel opened, Orca raised' : 'panel not opened'} ${Date.now() - t0}ms`,
  );
  if (opened) return;
  hints.set(slot, { text: 'Map in Orca', until: Date.now() + HINT_MS });
  repaintPaneKeys();
}

const gestures = new HoldGestures((slot) => {
  if (heldByNativeLongPress.has(slot)) return;
  void handleHold(slot);
});

async function handlePaneTap(key: number): Promise<void> {
  const slot = slotIdOfKey(key);
  if (panelSelecting && Date.now() - panelSelectAt < PANEL_SELECT_TTL_MS) {
    if (bridgeServer.send({ v: PROTOCOL_VERSION, type: 'keyPicked', key })) {
      void raise().catch(() => {});
      log.info(`tap key=${key} -> selected in Orca panel`);
      return;
    }
  }
  const v = views.get(slot);
  if (v && v.state !== 'unmapped') {
    views.set(slot, { ...v, focused: true });
    repaintPaneKeys();
  }
  const t0 = Date.now();
  const r = await deck.press(slot);
  log.info(`tap key=${key} -> ${r} ${Date.now() - t0}ms`);
  void refreshAll();
}

const folderController = new BotFolderController(orcaWithBots, {
  emitImage: emitSvgIfChanged,
  emitLayout: (actions) => emit({ type: 'folderLayout', actions }),
  emitClose: () => emit({ type: 'folderClose' }),
  raiseOrca: raise,
  refreshOrca: refreshAll,
  getTheme: () => appearanceState,
  log: (m) => log.info(m),
});

async function handleCommand(msg: { type?: string; key?: string; action?: string }): Promise<void> {
  switch (msg.type) {
    case 'folderActivate': {
      folderController.onActivate();
      return;
    }
    case 'folderDeactivate': {
      folderController.onDeactivate();
      return;
    }
    case 'folderTap': {
      if (msg.action) await folderController.onTap(msg.action);
      return;
    }
    case 'keyDown': {
      const m = /^pane:(\d+)$/.exec(msg.key ?? '');
      if (!m) return;
      const slot = slotIdOfKey(Number(m[1]));
      heldByNativeLongPress.delete(slot);
      gestures.keyDown(slot);
      return;
    }
    case 'keyHold': {
      const m = /^pane:(\d+)$/.exec(msg.key ?? '');
      if (!m) return;
      const slot = slotIdOfKey(Number(m[1]));
      // Cancel HoldGestures timer and fire hold once.
      const wasTapPending = gestures.keyUp(slot);
      if (wasTapPending && !heldByNativeLongPress.has(slot)) {
        heldByNativeLongPress.add(slot);
        await handleHold(slot);
      }
      return;
    }
    case 'keyUp': {
      const m = /^pane:(\d+)$/.exec(msg.key ?? '');
      if (!m) return;
      const key = Number(m[1]);
      const slot = slotIdOfKey(key);
      const wasNativeHold = heldByNativeLongPress.delete(slot);
      const isTap = gestures.keyUp(slot);
      if (!wasNativeHold && isTap) {
        await handlePaneTap(key);
      }
      return;
    }
    case 'tap': {
      if (!msg.key) return;
      const m = /^pane:(\d+)$/.exec(msg.key);
      if (m) {
        await handlePaneTap(Number(m[1]));
        return;
      }
      if (msg.key === 'attention') {
        const r = await deck.pressAttention();
        log.info(`tap attention -> ${r}`);
        void refreshAll();
        return;
      }
      if (msg.key === 'status') {
        log.info('tap status -> refreshing');
        await Promise.all([refreshAll(), readTmux(), installProbe.refresh(true)]);
        repaintInfoKeys();
        return;
      }
      if (msg.key === 'openPanel') {
        const opened = await openOrTogglePanel(1);
        if (opened === true) await raise().catch(() => {});
        log.info(`tap openPanel -> ${String(opened)}`);
        return;
      }
      return;
    }
    case 'cycleTheme': {
      const idx = THEME_CYCLE.indexOf(appearanceState.keyTheme);
      const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length]!;
      saveAppearance({ keyTheme: next });
      repaintPaneKeys();
      repaintInfoKeys();
      pushDeck(true);
      log.info(`theme -> ${next}`);
      return;
    }
    case 'toggleHighContrast': {
      saveAppearance({ highContrast: !appearanceState.highContrast });
      repaintPaneKeys();
      repaintInfoKeys();
      pushDeck(true);
      log.info(`highContrast -> ${appearanceState.highContrast}`);
      return;
    }
    case 'shutdown': {
      await shutdown('requested');
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Lifecycle: start bridge, loops, stdin reader, clean shutdown
// ---------------------------------------------------------------------------
let shuttingDown = false;
async function shutdown(reason: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info(`shutting down (${reason})`);
  try {
    bridgeStarted = false;
    await bridgeServer.stop();
  } catch {
    // ignore
  }
  process.exit(0);
}

process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

const initialPpid = process.ppid;
setInterval(() => {
  if (initialPpid > 1 && process.ppid !== initialPpid) {
    void shutdown('parent gone');
  }
}, 2000).unref();

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line.trim()) return;
  try {
    const parsed = JSON.parse(line) as { type?: string; key?: string };
    void handleCommand(parsed).catch(logFailure('command'));
  } catch {
    log.warn('malformed command from host');
  }
});
rl.on('close', () => {
  void shutdown('stdin closed');
});

async function main(): Promise<void> {
  try {
    await bridgeServer.start();
    bridgeStarted = true;
    log.info('bridge started');
  } catch (e) {
    log.warn(`bridge not started: ${String(e)}`);
  }

  emit({ type: 'appearance', ...appearanceState });
  emit({ type: 'ready', cols: COLS, rows: ROWS, keyCount: KEY_COUNT });

  await refreshAll();
  pushDeck(true);

  setInterval(() => void refreshAll(), 2000);
  setInterval(() => {
    tick++;
    if (isAnimating()) repaintPaneKeys();
    folderController.tick(spin);
  }, 250);
  setInterval(() => {
    repaintInfoKeys();
    pushDeck(false);
  }, 1000);
}

void main().catch((e) => {
  log.error(`fatal: ${String(e)}`);
  void shutdown('fatal');
});
