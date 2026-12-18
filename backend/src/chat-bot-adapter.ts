import {
  envHostId,
  runtimeHostId,
  type AdapterHealth,
  type AgentRawState,
  type FocusResult,
  type OrcaAdapter,
  type PaneInfo,
  type PaneStatusEvent,
  type Snapshot,
} from '@orca-agent-deck/core';
import { makeExec } from '@orca-agent-deck/adapter-cli';
import type { RuntimeClient } from '@orca-agent-deck/adapter-runtime';

interface PsAgent {
  paneKey?: string;
  orcaSessionId?: string;
  state?: string;
  agentType?: string | null;
  taskTitle?: string | null;
  displayName?: string | null;
  conversationName?: string | null;
  toolName?: string | null;
  interactivePrompt?: string | null;
  interrupted?: boolean;
  stateStartedAt?: number;
  updatedAt?: number;
  mainAgent?: {
    state?: string;
    outcome?: string | null;
    stateStartedAt?: number;
  };
  activity?: {
    status?: string;
    unread?: boolean;
    title?: string;
    childOf?: string;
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
  botHome?: boolean;
  isPinned?: boolean;
  isActive?: boolean;
  sortOrder?: number;
  status?: string;
  sidebarStatus?: string;
  unread?: boolean;
  lastActivityAt?: number | null;
  workspaceLineage?: {
    parentWorkspaceKey?: string;
  };
  agents?: PsAgent[];
}

interface PsResult {
  worktrees?: PsWorktree[];
}

interface BotInfo {
  id: string;
  name: string;
  folderWorkspaceId?: string;
  avatar?: string;
  avatarColor?: string | null;
  chatSessionId?: string | null;
  sidebarOrder?: number;
}

interface BotItem {
  uid: string;
  number: number;
  title: string;
  status: string;
  snoozedUntil?: number | null;
  updatedAt?: number;
  lastActivityAt?: number;
  chat?: {
    id?: string;
    kind?: string;
    title?: string;
  };
  question?: {
    eventId?: string;
    text?: string;
    gist?: string;
    decisions?: Array<{
      question?: string;
      replies?: Array<{
        label?: string;
        recommended?: boolean;
      }>;
    }>;
  } | null;
}

export interface BotDecisionReply {
  label: string;
  recommended: boolean;
}

export interface BotDecision {
  question: string;
  replies: BotDecisionReply[];
}

export interface BotItemDetail {
  uid: string;
  number: number;
  title: string;
  status: string;
  chatId?: string;
  questionEventId?: string;
  questionGist?: string;
  decisions: BotDecision[];
  updatedAt: number;
}

export interface BotWorkerDetail {
  paneKey: string;
  worktreeId: string;
  tabId: string;
  leafId: string;
  hostId: string;
  title: string;
  state: string;
  toolName?: string | null;
}

export interface BotSummaryMeta {
  botId: string;
  botName: string;
  homePaneKey: string;
  homeWorktreeId: string;
  homeTabId: string;
  homeLeafId: string;
  homeHostId: string;
  homeExecutionHostId: string;
  environment?: string | null;
  hostName?: string | null;
  homeChatId?: string;
  avatar?: string;
  needsYouCount: number;
  needsYouTitle?: string;
  workingChildren: number;
  waitingItems: number;
  needsYouItems: BotItemDetail[];
  waitingItemDetails: BotItemDetail[];
  activeWorkers: BotWorkerDetail[];
  targetPane?: {
    worktreeId: string;
    tabId: string;
    leafId: string;
    hostId: string;
  };
}

const RAW_STATES = new Set<AgentRawState>(['working', 'waiting', 'blocked', 'done', 'idle']);

const STATE_PRIORITY: Record<string, number> = {
  blocked: 5,
  waiting: 5,
  error: 4,
  working: 3,
  done: 2,
  idle: 1,
};

function splitStructuredPaneKey(paneKey: string): { tabId: string; leafId: string } | null {
  const idx = paneKey.lastIndexOf(':');
  if (idx <= 0 || idx === paneKey.length - 1) return null;
  return { tabId: paneKey.slice(0, idx), leafId: paneKey.slice(idx + 1) };
}

function isBotHomeWorktree(wt: PsWorktree): boolean {
  return (
    wt.botHome === true ||
    wt.workspaceKind === 'folder-workspace' ||
    wt.worktreeId.startsWith('folder:')
  );
}

/**
 * Wraps Orca's BridgedAdapter so:
 * 1. Orca Bots (`folder-workspace`) and structured Chat sessions (`structured-agent-session-*`)
 *    appear as first-class assignable panes alongside CLI terminals.
 * 2. Each Bot Home pane aggregates live state from:
 *    - `bots.items.list` (`needs_you` items!)
 *    - Secondary agents in the same bot folder (`Look around`, etc.)
 *    - Child worktree workers (`workspaceLineage.parentWorkspaceKey === botWorktreeId`)
 *    so both the Bot's keypad button AND the Attention key reflect "Needs you" and active subagents.
 * 3. Tapping a Bot/Chat key navigates straight into Orca via `terminal.reveal`, and focusing a Bot
 *    enables "Use the focused pane" and highlights the active key on the keypad.
 */
export class ChatAndBotAdapter implements OrcaAdapter {
  private readonly inner: OrcaAdapter;
  private readonly runtime: RuntimeClient;
  private readonly log: (m: string) => void;

  private cachedPs: { worktrees: PsWorktree[]; at: number } | null = null;
  private cachedBots: { bots: BotInfo[]; at: number } | null = null;
  private cachedItems = new Map<string, { items: BotItem[]; at: number }>();
  private cachedEnvs: { envs: Array<{ id: string; name: string }>; at: number } | null = null;
  private cachedRemotePs = new Map<string, { worktrees: PsWorktree[]; at: number }>();
  private refreshingRemote = new Set<string>();
  private readonly cliExec = makeExec();

  /** Latest aggregated metadata per Bot Home paneKey (for richer key badges & smart jump). */
  readonly botMetaByPane = new Map<string, BotSummaryMeta>();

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

  private async readBots(): Promise<BotInfo[]> {
    if (this.cachedBots && Date.now() - this.cachedBots.at < 30_000) {
      return this.cachedBots.bots;
    }
    try {
      const res = await this.runtime.call<{ bots?: BotInfo[] }>('bots.list');
      const bots = Array.isArray(res?.bots) ? res.bots : [];
      this.cachedBots = { bots, at: Date.now() };
      return bots;
    } catch {
      return this.cachedBots?.bots ?? [];
    }
  }

  private async readBotItems(botId: string): Promise<BotItem[]> {
    const cached = this.cachedItems.get(botId);
    if (cached && Date.now() - cached.at < 2000) {
      return cached.items;
    }
    try {
      const res = await this.runtime.call<{ items?: BotItem[] }>('bots.items.list', { botId });
      const items = Array.isArray(res?.items) ? res.items : [];
      this.cachedItems.set(botId, { items, at: Date.now() });
      return items;
    } catch {
      return cached?.items ?? [];
    }
  }

  private async readEnvironments(): Promise<Array<{ id: string; name: string }>> {
    if (this.cachedEnvs && Date.now() - this.cachedEnvs.at < 30_000) {
      return this.cachedEnvs.envs;
    }
    try {
      const out = await this.cliExec(['environment', 'list', '--json']);
      const parsed = JSON.parse(out) as {
        result?: { environments?: Array<{ id?: string; name?: string }> };
      };
      const envs = (parsed.result?.environments ?? [])
        .filter((e): e is { id: string; name: string } => Boolean(e.id && e.name))
        .map((e) => ({ id: e.id, name: e.name }));
      this.cachedEnvs = { envs, at: Date.now() };
      return envs;
    } catch {
      return this.cachedEnvs?.envs ?? [];
    }
  }

  private async readRemoteWorktrees(envId: string): Promise<PsWorktree[]> {
    const cached = this.cachedRemotePs.get(envId);
    const now = Date.now();
    if (cached && now - cached.at < 5000) {
      return cached.worktrees;
    }

    const fetchOnce = async (): Promise<PsWorktree[]> => {
      if (this.refreshingRemote.has(envId)) {
        return this.cachedRemotePs.get(envId)?.worktrees ?? [];
      }
      this.refreshingRemote.add(envId);
      try {
        const out = await this.cliExec(['worktree', 'ps', '--environment', envId, '--json']);
        const parsed = JSON.parse(out) as { ok?: boolean; result?: PsResult };
        if (parsed.ok && Array.isArray(parsed.result?.worktrees)) {
          this.cachedRemotePs.set(envId, { worktrees: parsed.result.worktrees, at: Date.now() });
          return parsed.result.worktrees;
        }
        return this.cachedRemotePs.get(envId)?.worktrees ?? [];
      } catch {
        // Expire stale remote bots if the server has been unreachable for >20s.
        if (cached && Date.now() - cached.at > 20_000) {
          this.cachedRemotePs.delete(envId);
          return [];
        }
        return cached?.worktrees ?? [];
      } finally {
        this.refreshingRemote.delete(envId);
      }
    };

    // First read awaits (so remote bots appear immediately on startup); subsequent refreshes run in background.
    if (!cached) {
      return fetchOnce();
    }
    void fetchOnce();
    return cached.worktrees;
  }

  async snapshot(): Promise<Snapshot> {
    const [snap, localWorktrees, bots, envs] = await Promise.all([
      this.inner.snapshot(),
      this.readWorktrees(0),
      this.readBots(),
      this.readEnvironments(),
    ]);

    const remoteBatches = await Promise.all(
      envs.map(async (env) => ({
        env,
        worktrees: await this.readRemoteWorktrees(env.id),
      })),
    );

    // Fetch local bot items in parallel (~5 ms each over local Unix socket).
    const itemsByBotId = new Map<string, BotItem[]>();
    await Promise.all(
      bots.map(async (b) => {
        itemsByBotId.set(b.id, await this.readBotItems(b.id));
      }),
    );

    const botByFolderWt = new Map<string, BotInfo>();
    const botByName = new Map<string, BotInfo>();
    for (const b of bots) {
      if (b.folderWorkspaceId) botByFolderWt.set(`folder:${b.folderWorkspaceId}`, b);
      botByName.set(b.name, b);
    }

    const statusByKey = new Map<string, PaneStatusEvent>();
    for (const s of snap.statuses) {
      if (!statusByKey.has(s.paneKey)) statusByKey.set(s.paneKey, s);
    }

    const existingKeys = new Set(snap.panes.map((p) => `${p.hostId}:${p.paneKey}`));
    const extraPanes: PaneInfo[] = [];

    this.botMetaByPane.clear();
    const now = Date.now();

    const processHostBatch = (
      worktrees: PsWorktree[],
      env: { id: string; name: string } | null,
      hostRankIndex: number,
    ) => {
      const childrenByBotWt = new Map<string, PsWorktree[]>();
      for (const wt of worktrees) {
        if (isBotHomeWorktree(wt)) continue;
        const parentKey =
          wt.workspaceLineage?.parentWorkspaceKey ||
          (!env && wt.bot && botByName.get(wt.bot)?.folderWorkspaceId
            ? `folder:${botByName.get(wt.bot)!.folderWorkspaceId}`
            : null);
        if (!parentKey) continue;
        const list = childrenByBotWt.get(parentKey) ?? [];
        list.push(wt);
        childrenByBotWt.set(parentKey, list);
      }

      worktrees.forEach((wt, wtIdx) => {
        const agents = Array.isArray(wt.agents) ? wt.agents : [];
        const hostId = env ? envHostId(env.id) : wt.hostId || 'local';
        const executionHostId = env ? runtimeHostId(env.id) : wt.hostId || 'local';
        const isBotHome = isBotHomeWorktree(wt);

        if (isBotHome) {
          const bot = !env
            ? (botByFolderWt.get(wt.worktreeId) ?? (wt.bot ? botByName.get(wt.bot) : undefined))
            : undefined;
          const structured = agents.filter((a) =>
            a.paneKey?.startsWith('structured-agent-session-'),
          );
          if (structured.length === 0) return;

          const homeAgent =
            structured.find((a) => bot?.chatSessionId && a.orcaSessionId === bot.chatSessionId) ??
            structured.find((a) => a.activity?.title === 'Home') ??
            structured[0]!;

          const homePaneKey = homeAgent.paneKey!;
          const parts = splitStructuredPaneKey(homePaneKey);
          if (!parts) return;

          const botName =
            bot?.name || wt.displayName || wt.bot || homeAgent.conversationName || 'Bot';
          const compositeKey = `${hostId}:${homePaneKey}`;

          if (!existingKeys.has(compositeKey)) {
            existingKeys.add(compositeKey);
            extraPanes.push({
              paneKey: homePaneKey,
              tabId: parts.tabId,
              leafId: parts.leafId,
              hostId,
              ...(env ? { hostName: env.name } : {}),
              handle: `chat:${homeAgent.orcaSessionId || parts.tabId}`,
              worktreeId: wt.worktreeId,
              title: botName,
              connected: true,
              exitCause: null,
              agentType: homeAgent.agentType ?? null,
              worktreePath: wt.path ?? null,
              environment: env?.id ?? null,
              repo: 'Bots',
              branch: null,
              tabTitle: 'Bot',
              orphaned: false,
              lastOutputAt: homeAgent.updatedAt ?? wt.lastActivityAt ?? null,
              sidebarRank: [
                hostRankIndex,
                -1,
                wt.isPinned ? 0 : 1,
                -(bot?.sidebarOrder ?? wt.sortOrder ?? 0),
                wtIdx,
                0,
              ],
            });
          }

          const botItems = bot ? (itemsByBotId.get(bot.id) ?? []) : [];
          const needsYouItems = botItems.filter(
            (item) =>
              item.status === 'needs_you' && (!item.snoozedUntil || item.snoozedUntil <= now),
          );
          const waitingItems = botItems.filter((item) => item.status === 'waiting');

          const childWts = childrenByBotWt.get(wt.worktreeId) ?? [];
          const allRelatedAgents: Array<{ agent: PsAgent; wt: PsWorktree; isChild: boolean }> = [
            ...structured.map((agent) => ({ agent, wt, isChild: agent !== homeAgent })),
            ...childWts.flatMap((cwt) =>
              (cwt.agents ?? [])
                .filter((a) => Boolean(a.paneKey))
                .map((agent) => ({ agent, wt: cwt, isChild: true })),
            ),
          ];

          let workingChildren = 0;
          let urgentChild: {
            agent: PsAgent;
            wt: PsWorktree;
            status: PaneStatusEvent;
            priority: number;
          } | null = null;
          let workingChild: {
            agent: PsAgent;
            wt: PsWorktree;
            status: PaneStatusEvent;
          } | null = null;

          for (const rel of allRelatedAgents) {
            const pk = rel.agent.paneKey!;
            const raw = (rel.agent.mainAgent?.state ?? rel.agent.state ?? 'idle') as AgentRawState;
            const existing = statusByKey.get(pk);
            const effective: PaneStatusEvent = existing ?? {
              paneKey: pk,
              state: RAW_STATES.has(raw) ? raw : 'idle',
              outcome: rel.agent.mainAgent?.outcome ?? null,
              toolName: rel.agent.toolName ?? null,
              agentType: rel.agent.agentType ?? null,
              stateStartedAt:
                rel.agent.mainAgent?.stateStartedAt ??
                rel.agent.stateStartedAt ??
                rel.agent.updatedAt ??
                0,
            };

            if (effective.state === 'working') {
              workingChildren++;
              if (!workingChild) {
                workingChild = { agent: rel.agent, wt: rel.wt, status: effective };
              }
            }

            const isBlocked =
              effective.state === 'blocked' ||
              effective.state === 'waiting' ||
              Boolean(rel.agent.interactivePrompt && effective.state !== 'done');
            const isError =
              effective.state === 'done' &&
              Boolean(effective.outcome) &&
              !['success', 'unconfirmed'].includes(effective.outcome!);

            const prio = isBlocked ? 5 : isError ? 4 : effective.awaiting ? 3 : 0;
            if (prio > 0 && (!urgentChild || prio > urgentChild.priority)) {
              urgentChild = { agent: rel.agent, wt: rel.wt, status: effective, priority: prio };
            }
          }

          const toItemDetail = (item: BotItem): BotItemDetail => ({
            uid: item.uid,
            number: item.number,
            title: item.title,
            status: item.status,
            chatId: item.chat?.id ?? bot?.chatSessionId ?? homeAgent.orcaSessionId,
            questionEventId: item.question?.eventId,
            questionGist: item.question?.gist ?? item.question?.text,
            decisions: (item.question?.decisions ?? [])
              .map((d) => ({
                question: d.question ?? '',
                replies: (d.replies ?? [])
                  .filter((r): r is { label: string; recommended?: boolean } =>
                    Boolean(r.label && r.label.trim()),
                  )
                  .map((r) => ({ label: r.label.trim(), recommended: r.recommended === true })),
              }))
              .filter((d) => d.replies.length > 0),
            updatedAt: item.updatedAt ?? item.lastActivityAt ?? now,
          });

          const activeWorkers: BotWorkerDetail[] = [];
          for (const rel of allRelatedAgents) {
            if (!rel.isChild) continue;
            const pk = rel.agent.paneKey!;
            const relParts = splitStructuredPaneKey(pk);
            if (!relParts) continue;
            const raw = (rel.agent.mainAgent?.state ?? rel.agent.state ?? 'idle') as AgentRawState;
            const eff = statusByKey.get(pk);
            const st = eff?.state ?? raw;
            if (st === 'working' || st === 'blocked' || st === 'waiting') {
              activeWorkers.push({
                paneKey: pk,
                worktreeId: rel.wt.worktreeId,
                tabId: relParts.tabId,
                leafId: relParts.leafId,
                hostId: executionHostId,
                title:
                  rel.agent.taskTitle ||
                  rel.agent.activity?.title ||
                  rel.wt.displayName ||
                  'Worker',
                state: st,
                toolName: eff?.toolName ?? rel.agent.toolName ?? null,
              });
            }
          }

          const meta: BotSummaryMeta = {
            botId: bot?.id ?? `${env?.id ?? 'local'}:${wt.worktreeId}`,
            botName,
            homePaneKey,
            homeWorktreeId: wt.worktreeId,
            homeTabId: parts.tabId,
            homeLeafId: parts.leafId,
            homeHostId: hostId,
            homeExecutionHostId: executionHostId,
            environment: env?.id ?? null,
            hostName: env?.name ?? null,
            homeChatId: bot?.chatSessionId ?? homeAgent.orcaSessionId,
            avatar: bot?.avatar,
            needsYouCount: needsYouItems.length,
            needsYouTitle: needsYouItems[0]?.title,
            workingChildren,
            waitingItems: waitingItems.length,
            needsYouItems: needsYouItems.map(toItemDetail),
            waitingItemDetails: waitingItems.map(toItemDetail),
            activeWorkers,
          };

          const homeStatus = statusByKey.get(homePaneKey);
          let rolledStatus: PaneStatusEvent | null = homeStatus ?? null;

          if (needsYouItems.length > 0) {
            const newestAt = Math.max(
              ...needsYouItems.map((i) => i.updatedAt ?? i.lastActivityAt ?? now),
            );
            rolledStatus = {
              paneKey: homePaneKey,
              state: 'blocked',
              outcome: null,
              toolName: `${needsYouItems.length} needs you`,
              agentType: homeAgent.agentType ?? 'claude',
              stateStartedAt: newestAt,
              awaiting: null,
            };
          } else if (urgentChild) {
            rolledStatus = {
              ...urgentChild.status,
              paneKey: homePaneKey,
            };
            const childParts = splitStructuredPaneKey(urgentChild.agent.paneKey!);
            if (childParts) {
              meta.targetPane = {
                worktreeId: urgentChild.wt.worktreeId,
                tabId: childParts.tabId,
                leafId: childParts.leafId,
                hostId: executionHostId,
              };
            }
          } else if (workingChild) {
            rolledStatus = {
              paneKey: homePaneKey,
              state: 'working',
              outcome: null,
              toolName:
                workingChildren > 1 ? `${workingChildren} active` : workingChild.status.toolName,
              agentType: homeAgent.agentType ?? workingChild.status.agentType ?? 'claude',
              stateStartedAt: workingChild.status.stateStartedAt,
            };
          } else if (!rolledStatus) {
            const rawState = (homeAgent.mainAgent?.state ?? homeAgent.state) as AgentRawState;
            if (RAW_STATES.has(rawState)) {
              rolledStatus = {
                paneKey: homePaneKey,
                state: rawState,
                outcome: homeAgent.mainAgent?.outcome ?? null,
                toolName: null,
                agentType: homeAgent.agentType ?? null,
                stateStartedAt:
                  homeAgent.mainAgent?.stateStartedAt ??
                  homeAgent.stateStartedAt ??
                  homeAgent.updatedAt ??
                  0,
              };
            }
          }

          if (rolledStatus) {
            statusByKey.set(homePaneKey, rolledStatus);
          }
          this.botMetaByPane.set(homePaneKey, meta);
          return;
        }

        // Non-bot-home git worktrees: expose structured chat sessions on both local & remote hosts.
        agents.forEach((a, agentIdx) => {
          if (!a.paneKey || !a.paneKey.startsWith('structured-agent-session-')) return;
          const compositeKey = `${hostId}:${a.paneKey}`;
          if (existingKeys.has(compositeKey)) return;

          const parts = splitStructuredPaneKey(a.paneKey);
          if (!parts) return;

          existingKeys.add(compositeKey);
          const title = a.taskTitle || wt.displayName || a.conversationName || 'Chat';
          const branch = wt.branch?.replace(/^refs\/heads\//, '') || wt.displayName || null;

          extraPanes.push({
            paneKey: a.paneKey,
            tabId: parts.tabId,
            leafId: parts.leafId,
            hostId,
            ...(env ? { hostName: env.name } : {}),
            handle: `chat:${a.orcaSessionId || parts.tabId}`,
            worktreeId: wt.worktreeId,
            title,
            connected: true,
            exitCause: null,
            agentType: a.agentType ?? null,
            worktreePath: wt.path ?? null,
            environment: env?.id ?? null,
            repo: wt.repo ?? wt.bot ?? null,
            branch,
            tabTitle: a.conversationName || 'Chat',
            orphaned: false,
            lastOutputAt: a.updatedAt ?? wt.lastActivityAt ?? null,
            sidebarRank: [
              hostRankIndex,
              0,
              wt.isPinned ? 0 : 1,
              -(wt.sortOrder ?? 0),
              wtIdx,
              agentIdx,
            ],
          });

          if (!statusByKey.has(a.paneKey)) {
            const rawState = (a.mainAgent?.state ?? a.state) as AgentRawState;
            if (RAW_STATES.has(rawState)) {
              statusByKey.set(a.paneKey, {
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
    };

    processHostBatch(localWorktrees, null, 0);
    remoteBatches.forEach(({ env, worktrees }, idx) => {
      processHostBatch(worktrees, env, idx + 1);
    });

    if (extraPanes.length > 0) {
      snap.panes = [...extraPanes, ...snap.panes];
    }
    snap.statuses = [...statusByKey.values()];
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

    const structured = (active.agents ?? []).filter((a) =>
      a.paneKey?.startsWith('structured-agent-session-'),
    );

    if (isBotHomeWorktree(active) && structured.length > 0) {
      const home = structured.find((a) => a.activity?.title === 'Home') ?? structured[0]!;
      this.focusHostId = active.hostId || 'local';
      this.focusNote = `active-bot=${active.displayName ?? active.worktreeId}`;
      return home.paneKey!;
    }

    const sorted = structured.sort((x, y) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0));
    if (sorted[0]?.paneKey) {
      this.focusHostId = active.hostId || 'local';
      this.focusNote = `active-chat=${active.displayName ?? active.worktreeId}`;
      return sorted[0].paneKey;
    }

    this.focusHostId = this.inner.focusHostId ?? active.hostId ?? null;
    this.focusNote = this.inner.focusNote ?? '';
    return null;
  }

  async revealTarget(target: {
    worktreeId: string;
    tabId: string;
    leafId: string;
    hostId: string;
  }): Promise<boolean> {
    try {
      const res = await this.runtime.call<{ reveal?: { navigated?: boolean } }>('terminal.reveal', {
        worktreeId: target.worktreeId,
        tabId: target.tabId,
        leafId: target.leafId,
        executionHostId: target.hostId || 'local',
      });
      return res?.reveal?.navigated !== false;
    } catch (e) {
      this.log(`reveal failed: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /** Sends a reply to an Orca chat session using the official `orca agent send` CLI command. */
  async sendAgentReply(chatId: string, text: string, environment?: string | null): Promise<boolean> {
    try {
      const envArgs = environment ? ['--environment', environment] : [];
      await this.cliExec(['agent', 'send', `orca_session_id:${chatId}`, text, ...envArgs, '--json']);
      this.cachedItems.clear();
      return true;
    } catch (e) {
      this.log(`agent send failed: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /** Returns all discovered Bot Home summaries, sorted Needs You first, then Working, then by name. */
  listBots(): BotSummaryMeta[] {
    return [...this.botMetaByPane.values()].sort((a, b) => {
      if (a.needsYouCount !== b.needsYouCount) return b.needsYouCount - a.needsYouCount;
      if (a.workingChildren !== b.workingChildren) return b.workingChildren - a.workingChildren;
      return a.botName.localeCompare(b.botName);
    });
  }

  async focus(pane: Parameters<OrcaAdapter['focus']>[0]): Promise<FocusResult> {
    const isStructuredChat =
      pane.handle.startsWith('chat:') || pane.paneKey.startsWith('structured-agent-session-');

    if (isStructuredChat && pane.worktreeId && pane.tabId && pane.leafId) {
      // If a Bot has an urgent child session needing input, jump directly to it; otherwise open the Bot Home.
      const meta = this.botMetaByPane.get(pane.paneKey);
      const executionHostId = pane.environment
        ? runtimeHostId(pane.environment)
        : (meta?.homeExecutionHostId ?? pane.hostId ?? 'local');
      const target = meta?.targetPane ?? {
        worktreeId: pane.worktreeId,
        tabId: pane.tabId,
        leafId: pane.leafId,
        hostId: executionHostId,
      };

      try {
        const res = await this.runtime.call<{ reveal?: { navigated?: boolean } }>(
          'terminal.reveal',
          {
            worktreeId: target.worktreeId,
            tabId: target.tabId,
            leafId: target.leafId,
            executionHostId: target.hostId,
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

export { STATE_PRIORITY };
