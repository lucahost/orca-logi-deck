import type {
  AdapterHealth,
  AgentRawState,
  FocusResult,
  OrcaAdapter,
  PaneInfo,
  PaneStatusEvent,
  Snapshot,
} from '@orca-agent-deck/core';
import type { RuntimeClient } from '@orca-agent-deck/adapter-runtime';

interface PsAgent {
  paneKey?: string;
  orcaSessionId?: string;
  state?: string;
  agentType?: string | null;
  taskTitle?: string | null;
  displayName?: string | null;
  conversationName?: string | null;
  stateStartedAt?: number;
  updatedAt?: number;
  mainAgent?: {
    state?: string;
    outcome?: string | null;
    stateStartedAt?: number;
  };
}

interface PsWorktree {
  worktreeId: string;
  workspaceKind?: string;
  hostId?: string;
  repo?: string | null;
  branch?: string | null;
  path?: string | null;
  displayName?: string | null;
  bot?: string | null;
  isPinned?: boolean;
  isActive?: boolean;
  sortOrder?: number;
  lastActivityAt?: number | null;
  agents?: PsAgent[];
}

interface PsResult {
  worktrees?: PsWorktree[];
}

const RAW_STATES = new Set<AgentRawState>(['working', 'waiting', 'blocked', 'done', 'idle']);

function splitStructuredPaneKey(paneKey: string): { tabId: string; leafId: string } | null {
  const idx = paneKey.lastIndexOf(':');
  if (idx <= 0 || idx === paneKey.length - 1) return null;
  return { tabId: paneKey.slice(0, idx), leafId: paneKey.slice(idx + 1) };
}

/**
 * Wraps Orca's CliAdapter/RuntimeAdapter so Orca Bots (`folder-workspace`) and structured Chat
 * sessions (`structured-agent-session-...`) appear as assignable panes alongside CLI terminals,
 * support "Use the focused pane", and jump straight to the bot/chat via `terminal.reveal`.
 */
export class ChatAndBotAdapter implements OrcaAdapter {
  private readonly inner: OrcaAdapter;
  private readonly runtime: RuntimeClient;
  private readonly log: (m: string) => void;
  private cachedPs: { worktrees: PsWorktree[]; at: number } | null = null;

  focusNote = '';
  focusHostId: string | null = null;

  constructor(inner: OrcaAdapter, runtime: RuntimeClient, log: (m: string) => void = () => {}) {
    this.inner = inner;
    this.runtime = runtime;
    this.log = log;
  }

  get minReadIntervalMs(): number | undefined {
    return this.inner.minReadIntervalMs;
  }

  health(): Promise<AdapterHealth> {
    return this.inner.health();
  }

  markWorktreeRead(worktreeId: string): Promise<void> {
    return this.inner.markWorktreeRead?.(worktreeId) ?? Promise.resolve();
  }

  private async readWorktrees(maxAgeMs = 0): Promise<PsWorktree[]> {
    if (this.cachedPs && maxAgeMs > 0 && Date.now() - this.cachedPs.at < maxAgeMs) {
      return this.cachedPs.worktrees;
    }
    try {
      const res = await this.runtime.call<PsResult>('worktree.ps');
      const worktrees = Array.isArray(res?.worktrees) ? res.worktrees : [];
      this.cachedPs = { worktrees, at: Date.now() };
      return worktrees;
    } catch {
      return this.cachedPs?.worktrees ?? [];
    }
  }

  async snapshot(): Promise<Snapshot> {
    const [snap, worktrees] = await Promise.all([this.inner.snapshot(), this.readWorktrees(0)]);
    const existingKeys = new Set(snap.panes.map((p) => `${p.hostId}:${p.paneKey}`));
    const existingStatusKeys = new Set(snap.statuses.map((s) => s.paneKey));

    const extraPanes: PaneInfo[] = [];
    const extraStatuses: PaneStatusEvent[] = [];

    worktrees.forEach((wt, wtIdx) => {
      const agents = Array.isArray(wt.agents) ? wt.agents : [];
      const hostId = wt.hostId || 'local';
      const isBotHome =
        wt.workspaceKind === 'folder-workspace' || wt.worktreeId.startsWith('folder:');

      agents.forEach((a, agentIdx) => {
        if (!a.paneKey || !a.paneKey.startsWith('structured-agent-session-')) return;
        const compositeKey = `${hostId}:${a.paneKey}`;
        if (existingKeys.has(compositeKey)) return;

        const parts = splitStructuredPaneKey(a.paneKey);
        if (!parts) return;

        existingKeys.add(compositeKey);

        const title = isBotHome
          ? wt.displayName || wt.bot || a.conversationName || 'Bot'
          : a.taskTitle || wt.displayName || a.conversationName || 'Chat';

        const branch = isBotHome
          ? null
          : wt.branch?.replace(/^refs\/heads\//, '') || wt.displayName || null;

        extraPanes.push({
          paneKey: a.paneKey,
          tabId: parts.tabId,
          leafId: parts.leafId,
          hostId,
          handle: `chat:${a.orcaSessionId || parts.tabId}`,
          worktreeId: wt.worktreeId,
          title,
          connected: true,
          exitCause: null,
          agentType: a.agentType ?? null,
          worktreePath: wt.path ?? null,
          environment: null,
          repo: isBotHome ? 'Bots' : (wt.repo ?? wt.bot ?? null),
          branch,
          tabTitle: isBotHome ? 'Bot' : (a.conversationName || 'Chat'),
          orphaned: false,
          lastOutputAt: a.updatedAt ?? wt.lastActivityAt ?? null,
          // Put Bot homes at the top of Orca's sidebar picker, then structured chats by recency.
          sidebarRank: [
            0,
            isBotHome ? -1 : 0,
            wt.isPinned ? 0 : 1,
            -(wt.sortOrder ?? 0),
            wtIdx,
            agentIdx,
          ],
        });

        if (!existingStatusKeys.has(a.paneKey)) {
          const rawState = (a.mainAgent?.state ?? a.state) as AgentRawState;
          if (RAW_STATES.has(rawState)) {
            existingStatusKeys.add(a.paneKey);
            extraStatuses.push({
              paneKey: a.paneKey,
              state: rawState,
              outcome: a.mainAgent?.outcome ?? null,
              toolName: null,
              agentType: a.agentType ?? null,
              stateStartedAt: a.mainAgent?.stateStartedAt ?? a.stateStartedAt ?? a.updatedAt ?? 0,
            });
          }
        }
      });
    });

    if (extraPanes.length > 0) {
      snap.panes = [...extraPanes, ...snap.panes];
    }
    if (extraStatuses.length > 0) {
      snap.statuses = [...snap.statuses, ...extraStatuses];
    }
    return snap;
  }

  async focusedPaneKey(maxAgeMs = 0): Promise<string | null> {
    const innerFocused = (await this.inner.focusedPaneKey?.(maxAgeMs)) ?? null;
    if (innerFocused) {
      this.focusHostId = this.inner.focusHostId ?? 'local';
      this.focusNote = this.inner.focusNote ?? '';
      return innerFocused;
    }

    const worktrees = await this.readWorktrees(Math.max(maxAgeMs, 300));
    const active = worktrees.find((w) => w.isActive);
    if (!active) {
      this.focusHostId = this.inner.focusHostId ?? null;
      this.focusNote = this.inner.focusNote ?? 'no-active-worktree';
      return null;
    }

    const structured = (active.agents ?? [])
      .filter((a) => a.paneKey?.startsWith('structured-agent-session-'))
      .sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0));

    if (structured[0]?.paneKey) {
      this.focusHostId = active.hostId || 'local';
      this.focusNote = `active-chat=${active.displayName ?? active.worktreeId}`;
      return structured[0].paneKey;
    }

    this.focusHostId = this.inner.focusHostId ?? active.hostId ?? null;
    this.focusNote = this.inner.focusNote ?? '';
    return null;
  }

  async focus(pane: Parameters<OrcaAdapter['focus']>[0]): Promise<FocusResult> {
    const isStructuredChat =
      pane.handle.startsWith('chat:') || pane.paneKey.startsWith('structured-agent-session-');

    if (isStructuredChat && pane.worktreeId && pane.tabId && pane.leafId) {
      try {
        const res = await this.runtime.call<{ reveal?: { navigated?: boolean } }>(
          'terminal.reveal',
          {
            worktreeId: pane.worktreeId,
            tabId: pane.tabId,
            leafId: pane.leafId,
            executionHostId: pane.hostId || 'local',
          },
        );
        if (res?.reveal?.navigated === false) {
          return { ok: false, error: 'not navigated' };
        }
        return { ok: true };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        this.log(`chat focus failed: ${msg}`);
        return { ok: false, error: msg };
      }
    }

    return this.inner.focus(pane);
  }
}
