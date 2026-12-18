import type { KeyTheme } from '@orca-agent-deck/core';
import type { BotItemDetail, BotSummaryMeta, ChatAndBotAdapter } from './chat-bot-adapter.ts';

const FONT = 'Helvetica Neue, Helvetica, Arial, sans-serif';

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

function charEm(c: string): number {
  if (c === 'W' || c === 'M' || c === 'm') return 0.9;
  if (c === 'w') return 0.76;
  if ('ilI.,\'":;!|`'.includes(c)) return 0.32;
  if (c === ' ') return 0.28;
  if ('tfrj()[]{}/\\-'.includes(c)) return 0.38;
  if (c >= 'A' && c <= 'Z') return 0.72;
  if (c >= '0' && c <= '9') return 0.58;
  return 0.56;
}

function measure(text: string, fontSize: number): number {
  let w = 0;
  for (const c of text) w += charEm(c);
  return w * fontSize;
}

function wrapLines(text: string, fontSize: number, maxWidth: number, maxLines: number): string[] {
  const tokens = text.match(/[^\s._/-]+[._/-]?|\s+/g) ?? [text];
  const lines: string[] = [];
  let cur = '';

  const push = (l: string) => {
    const t = l.trim();
    if (t) lines.push(t);
  };

  for (let tok of tokens) {
    if (tok.trim() === '') {
      if (cur && !cur.endsWith(' ')) cur += ' ';
      continue;
    }
    while (measure(tok, fontSize) > maxWidth) {
      if (cur.trim()) {
        push(cur);
        cur = '';
      }
      let cut = tok.length - 1;
      while (cut > 1 && measure(tok.slice(0, cut), fontSize) > maxWidth) cut--;
      push(tok.slice(0, cut));
      tok = tok.slice(cut);
    }
    if (measure((cur + tok).trim(), fontSize) <= maxWidth) {
      cur += tok;
    } else {
      push(cur);
      cur = tok;
    }
  }
  push(cur);

  if (lines.length <= maxLines) return lines;
  const clipped = lines.slice(0, maxLines);
  let last = clipped[maxLines - 1]!;
  while (last.length > 1 && measure(`${last}…`, fontSize) > maxWidth) {
    last = last.slice(0, -1);
  }
  clipped[maxLines - 1] = `${last.replace(/[\s._/-]+$/, '')}…`;
  return clipped;
}

function fitBody(
  text: string,
  sizes: ReadonlyArray<readonly [number, number, number]> = [
    [22, 2, 26],
    [18, 3, 22],
    [15.5, 4, 18.5],
    [14, 4, 17],
  ],
): { lines: string[]; fontSize: number; lineHeight: number } {
  const clean = text.trim() || 'Item';
  for (const [fontSize, maxLines, lineHeight] of sizes) {
    const lines = wrapLines(clean, fontSize, 122, maxLines);
    const fits = !lines[lines.length - 1]?.endsWith('…');
    if (fits || fontSize === sizes[sizes.length - 1]![0]) {
      return { lines, fontSize, lineHeight };
    }
  }
  return { lines: [clean.slice(0, 14)], fontSize: 14, lineHeight: 17 };
}

function cardSvg(opts: {
  bgTop: string;
  bgBot: string;
  border: string;
  borderWidth?: number;
  borderOpacity?: number;
  topLeft?: string;
  topRight?: string;
  body: string;
  pillText?: string;
  pillBg?: string;
  pillColor?: string;
}): string {
  const bw = opts.borderWidth ?? 2.5;
  const bo = opts.borderOpacity ?? 0.55;
  const inset = bw / 2;
  const pill = opts.pillText
    ? `<rect x="12" y="111" width="120" height="22" rx="11" fill="${opts.pillBg ?? 'rgba(0,0,0,0.32)'}"/>` +
      `<text x="72" y="126.5" text-anchor="middle" fill="${opts.pillColor ?? '#F8FAFC'}" font-family="${FONT}" font-size="11.5" font-weight="800" letter-spacing="0.4">${esc(opts.pillText)}</text>`
    : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="${opts.bgTop}"/><stop offset="100%" stop-color="${opts.bgBot}"/>` +
    `</linearGradient></defs>` +
    `<rect width="144" height="144" fill="url(#bg)"/>` +
    `<rect x="${inset}" y="${inset}" width="${144 - bw}" height="${144 - bw}" rx="18" fill="none" stroke="${opts.border}" stroke-width="${bw}" stroke-opacity="${bo}"/>` +
    (opts.topLeft ?? '') +
    (opts.topRight ?? '') +
    opts.body +
    pill +
    `</svg>`
  );
}

function centeredLinesSvg(
  text: string,
  centerY: number,
  color = '#FFFFFF',
  sizes?: ReadonlyArray<readonly [number, number, number]>,
): string {
  const { lines, fontSize, lineHeight } = fitBody(text, sizes);
  const totalH = lines.length * lineHeight;
  const firstY = centerY - totalH / 2 + fontSize * 0.8;
  return lines
    .map(
      (line, i) =>
        `<text x="72" y="${(firstY + i * lineHeight).toFixed(1)}" text-anchor="middle" fill="${color}" font-family="${FONT}" font-size="${fontSize}" font-weight="700">${esc(line)}</text>`,
    )
    .join('');
}

function spinnerSvg(spin: number, accent = '#93C5FD'): string {
  const angle = (spin % 8) * 45;
  return (
    `<g transform="translate(120 24)">` +
    `<circle r="9" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="3"/>` +
    `<g transform="rotate(${angle})">` +
    `<path d="M 0 -9 A 9 9 0 0 1 9 0" fill="none" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>` +
    `</g></g>`
  );
}

type FolderView =
  | { kind: 'root' }
  | { kind: 'bot'; botId: string }
  | {
      kind: 'question';
      botId: string;
      itemNumber: number;
      decisionIndex: number;
      answers: Array<{ question: string; reply: string }>;
    };

export interface FolderHostCallbacks {
  emitImage: (key: string, svg: string) => void;
  emitLayout: (actions: string[]) => void;
  emitClose: () => void;
  raiseOrca: () => Promise<void>;
  refreshOrca: () => Promise<void>;
  getTheme: () => { keyTheme: KeyTheme; highContrast: boolean };
  log: (msg: string) => void;
}

const ARM_TTL_MS = 6000;
const TOAST_MS = 2200;

/**
 * 3-level interactive drill-down controller for the Logi MX Creative Keypad Dynamic Folder:
 *   Level 0 (root):     All Bots (Needs You first) + Attention quick-jump + Exit
 *   Level 1 (bot):      That Bot's Needs You items + Active child workers + Waiting items + Open Orca
 *   Level 2 (question): Decision reply options (with ★ REC highlight + 2-tap confirm) -> sends via `orca agent send`
 */
export class BotFolderController {
  private readonly adapter: ChatAndBotAdapter;
  private readonly cb: FolderHostCallbacks;

  private active = false;
  private view: FolderView = { kind: 'root' };
  private lastLayoutSig = '';
  private armed: { optionIndex: number; until: number } | null = null;
  private toast: { text: string; ok: boolean; until: number } | null = null;
  private sending = false;
  private spin = 0;

  constructor(adapter: ChatAndBotAdapter, cb: FolderHostCallbacks) {
    this.adapter = adapter;
    this.cb = cb;
  }

  onActivate(): void {
    this.active = true;
    this.view = { kind: 'root' };
    this.armed = null;
    this.lastLayoutSig = '';
    this.render(true);
  }

  onDeactivate(): void {
    this.active = false;
    this.armed = null;
  }

  tick(spin: number): void {
    this.spin = spin;
    const now = Date.now();
    if (this.armed && this.armed.until <= now) {
      this.armed = null;
      if (this.active) this.render(false);
    }
    if (this.toast && this.toast.until <= now) {
      this.toast = null;
      if (this.active) this.render(false);
    }
    this.renderFolderCover();
    if (this.active) {
      this.render(false);
    }
  }

  /** Renders the live entry button ("Orca Bot Deck") shown on the user's main MX Keypad page. */
  renderFolderCover(): void {
    const bots = this.adapter.listBots();
    const totalNeeds = bots.reduce((sum, b) => sum + b.needsYouCount, 0);
    const totalWorking = bots.reduce((sum, b) => sum + b.workingChildren, 0);

    let svg: string;
    if (totalNeeds > 0) {
      svg = cardSvg({
        bgTop: '#EA580C',
        bgBot: '#9A3412',
        border: '#FDE68A',
        borderWidth: 3,
        borderOpacity: 0.75,
        body:
          `<text x="72" y="30" text-anchor="middle" fill="#FEF3C7" font-family="${FONT}" font-size="12" font-weight="800" letter-spacing="1">BOT DECK</text>` +
          `<text x="72" y="90" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="54" font-weight="800">${totalNeeds}</text>`,
        pillText: totalNeeds === 1 ? '1 NEEDS YOU' : `${totalNeeds} NEEDS YOU`,
        pillColor: '#FEF3C7',
      });
    } else if (totalWorking > 0) {
      svg = cardSvg({
        bgTop: '#2563EB',
        bgBot: '#1E3A8A',
        border: '#93C5FD',
        topRight: spinnerSvg(this.spin, '#93C5FD'),
        body:
          `<text x="72" y="32" text-anchor="middle" fill="#DBEAFE" font-family="${FONT}" font-size="12" font-weight="800" letter-spacing="1">BOT DECK</text>` +
          `<text x="72" y="88" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="44" font-weight="800">${bots.length}</text>`,
        pillText: `${totalWorking} WORKING`,
        pillColor: '#DBEAFE',
      });
    } else {
      svg = cardSvg({
        bgTop: '#0F766E',
        bgBot: '#115E59',
        border: '#5EEAD4',
        body:
          `<text x="72" y="32" text-anchor="middle" fill="#CCFBF1" font-family="${FONT}" font-size="12" font-weight="800" letter-spacing="1">BOT DECK</text>` +
          `<text x="72" y="88" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="46" font-weight="800">${bots.length}</text>`,
        pillText: 'OPEN BOTS',
        pillColor: '#CCFBF1',
      });
    }

    this.cb.emitImage('folderBtn', svg);
  }

  private findBot(botId: string): BotSummaryMeta | undefined {
    return this.adapter.listBots().find((b) => b.botId === botId);
  }

  private findItem(bot: BotSummaryMeta, itemNumber: number): BotItemDetail | undefined {
    return (
      bot.needsYouItems.find((i) => i.number === itemNumber) ??
      bot.waitingItemDetails.find((i) => i.number === itemNumber)
    );
  }

  render(forceLayout: boolean): void {
    const bots = this.adapter.listBots();
    const actions: string[] = [];
    const images = new Map<string, string>();

    if (this.toast && this.toast.until > Date.now()) {
      const ok = this.toast.ok;
      const toastSvg = cardSvg({
        bgTop: ok ? '#16A34A' : '#DC2626',
        bgBot: ok ? '#14532D' : '#7F1D1D',
        border: ok ? '#86EFAC' : '#FCA5A5',
        borderWidth: 4,
        borderOpacity: 0.9,
        body:
          `<text x="72" y="64" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="34" font-weight="800">${ok ? '✓' : '✕'}</text>` +
          centeredLinesSvg(this.toast.text, 98, '#FFFFFF', [[18, 2, 21]]),
      });
      actions.push('toast');
      images.set('toast', toastSvg);
    } else if (this.view.kind === 'root') {
      actions.push('exit');
      images.set(
        'exit',
        cardSvg({
          bgTop: '#1E2430',
          bgBot: '#11151E',
          border: '#475569',
          body:
            `<path d="M 58 46 L 86 74 M 86 46 L 58 74" stroke="#CBD5E1" stroke-width="5" stroke-linecap="round"/>`,
          pillText: 'EXIT',
          pillColor: '#CBD5E1',
        }),
      );

      const firstUrgentBot = bots.find((b) => b.needsYouCount > 0);
      const totalNeeds = bots.reduce((s, b) => s + b.needsYouCount, 0);
      actions.push('urgent');
      images.set(
        'urgent',
        totalNeeds > 0 && firstUrgentBot
          ? cardSvg({
              bgTop: '#EA580C',
              bgBot: '#9A3412',
              border: '#FDE68A',
              borderWidth: 3,
              borderOpacity: 0.8,
              body:
                `<text x="72" y="29" text-anchor="middle" fill="#FEF3C7" font-family="${FONT}" font-size="11.5" font-weight="800" letter-spacing="1">NEEDS YOU</text>` +
                `<text x="72" y="88" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="52" font-weight="800">${totalNeeds}</text>`,
              pillText: 'ANSWER NOW',
              pillColor: '#FEF3C7',
            })
          : cardSvg({
              bgTop: '#16202C',
              bgBot: '#0E151E',
              border: '#34D399',
              body:
                `<circle cx="72" cy="60" r="20" fill="rgba(16,185,129,0.16)" stroke="#34D399" stroke-width="3"/>` +
                `<path d="M 63 60 L 69 66 L 82 52" fill="none" stroke="#34D399" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`,
              pillText: 'ALL CLEAR',
              pillColor: '#6EE7B7',
            }),
      );

      for (const b of bots) {
        const key = `bot:${b.botId}`;
        actions.push(key);
        const isNeeds = b.needsYouCount > 0;
        const isWorking = !isNeeds && b.workingChildren > 0;
        const hostBadge = b.hostName
          ? b.hostName.length > 10
            ? `${b.hostName.slice(0, 9)}…`
            : b.hostName
          : '';
        images.set(
          key,
          cardSvg({
            bgTop: isNeeds ? '#EA580C' : isWorking ? '#2563EB' : '#059669',
            bgBot: isNeeds ? '#9A3412' : isWorking ? '#1E3A8A' : '#065F46',
            border: isNeeds ? '#FDE68A' : isWorking ? '#93C5FD' : '#6EE7B7',
            topLeft: isNeeds
              ? `<rect x="12" y="13" width="38" height="22" rx="11" fill="rgba(0,0,0,0.34)"/><text x="31" y="29" text-anchor="middle" fill="#FEF3C7" font-family="${FONT}" font-size="13" font-weight="800">${b.needsYouCount}!</text>`
              : b.workingChildren > 0
                ? `<rect x="12" y="13" width="44" height="22" rx="11" fill="rgba(0,0,0,0.30)"/><text x="34" y="29" text-anchor="middle" fill="#DBEAFE" font-family="${FONT}" font-size="12" font-weight="700">${b.workingChildren} run</text>`
                : hostBadge
                  ? `<rect x="12" y="13" width="66" height="20" rx="10" fill="rgba(0,0,0,0.28)"/><text x="45" y="27" text-anchor="middle" fill="#D1FAE5" font-family="${FONT}" font-size="10.5" font-weight="700">${esc(hostBadge)}</text>`
                  : '',
            topRight: isNeeds
              ? `<g transform="translate(120 24)"><circle r="11" fill="#FDE68A"/><rect x="-1.8" y="-6.2" width="3.6" height="7.4" rx="1.6" fill="#7C2D12"/><circle cx="0" cy="4.8" r="2" fill="#7C2D12"/></g>`
              : isWorking
                ? spinnerSvg(this.spin, '#93C5FD')
                : '',
            body: centeredLinesSvg(b.botName, 71, '#FFFFFF', [
              [22, 2, 26],
              [19, 3, 22],
              [16, 3, 19],
            ]),
            pillText: isNeeds
              ? `${b.needsYouCount} NEEDS YOU`
              : isWorking
                ? `WORKING · ${b.workingChildren}`
                : 'TAP TO OPEN',
            pillColor: isNeeds ? '#FEF3C7' : isWorking ? '#DBEAFE' : '#D1FAE5',
          }),
        );
      }
    } else if (this.view.kind === 'bot') {
      const bot = this.findBot(this.view.botId);
      if (!bot) {
        this.view = { kind: 'root' };
        this.render(true);
        return;
      }

      actions.push('back');
      images.set(
        'back',
        cardSvg({
          bgTop: '#1E2430',
          bgBot: '#11151E',
          border: '#64748B',
          body: `<path d="M 84 60 L 58 60 M 69 48 L 57 60 L 69 72" fill="none" stroke="#E2E8F0" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
          pillText: 'ALL BOTS',
          pillColor: '#E2E8F0',
        }),
      );

      actions.push('openBot');
      images.set(
        'openBot',
        cardSvg({
          bgTop: '#1E3A5F',
          bgBot: '#0F172A',
          border: '#38BDF8',
          body: centeredLinesSvg(bot.botName, 62, '#F8FAFC', [
            [18, 3, 21],
            [15, 3, 18],
          ]),
          pillText: 'OPEN IN ORCA',
          pillColor: '#7DD3FC',
        }),
      );

      // 1. Needs You items first (amber-orange!)
      for (const item of bot.needsYouItems) {
        const key = `item:${item.number}`;
        actions.push(key);
        const optCount = item.decisions[0]?.replies.length ?? 0;
        images.set(
          key,
          cardSvg({
            bgTop: '#EA580C',
            bgBot: '#9A3412',
            border: '#FDE68A',
            borderWidth: 3,
            borderOpacity: 0.8,
            topLeft: `<rect x="12" y="12" width="44" height="21" rx="10.5" fill="rgba(0,0,0,0.34)"/><text x="34" y="27" text-anchor="middle" fill="#FEF3C7" font-family="${FONT}" font-size="12" font-weight="800">#${item.number}</text>`,
            topRight: `<g transform="translate(120 23)"><circle r="10.5" fill="#FDE68A"/><rect x="-1.7" y="-5.8" width="3.4" height="7" rx="1.5" fill="#7C2D12"/><circle cx="0" cy="4.4" r="1.9" fill="#7C2D12"/></g>`,
            body: centeredLinesSvg(item.title, 72, '#FFFFFF', [
              [17, 3, 20],
              [14.5, 4, 17],
            ]),
            pillText: optCount > 0 ? `${optCount} OPTIONS →` : 'NEEDS YOU',
            pillColor: '#FEF3C7',
          }),
        );
      }

      // 2. Active child workers (cobalt blue + spinner!)
      bot.activeWorkers.forEach((w, idx) => {
        const key = `worker:${idx}`;
        actions.push(key);
        const isBlocked = w.state === 'blocked' || w.state === 'waiting';
        images.set(
          key,
          cardSvg({
            bgTop: isBlocked ? '#D97706' : '#2563EB',
            bgBot: isBlocked ? '#92400E' : '#1E3A8A',
            border: isBlocked ? '#FDE68A' : '#93C5FD',
            topLeft: `<rect x="12" y="12" width="60" height="20" rx="10" fill="rgba(0,0,0,0.30)"/><text x="42" y="26" text-anchor="middle" fill="#DBEAFE" font-family="${FONT}" font-size="10.5" font-weight="700">WORKER</text>`,
            topRight: isBlocked ? '' : spinnerSvg(this.spin, '#93C5FD'),
            body: centeredLinesSvg(w.title, 72, '#FFFFFF', [
              [16.5, 3, 20],
              [14, 4, 17],
            ]),
            pillText: isBlocked ? 'NEEDS INPUT' : w.toolName ? w.toolName.slice(0, 14) : 'WORKING',
            pillColor: isBlocked ? '#FEF3C7' : '#DBEAFE',
          }),
        );
      });

      // 3. Waiting items (calm slate-indigo)
      for (const item of bot.waitingItemDetails) {
        const key = `wait:${item.number}`;
        actions.push(key);
        images.set(
          key,
          cardSvg({
            bgTop: '#312E81',
            bgBot: '#1E1B4B',
            border: '#A5B4FC',
            topLeft: `<rect x="12" y="12" width="44" height="21" rx="10.5" fill="rgba(0,0,0,0.30)"/><text x="34" y="27" text-anchor="middle" fill="#E0E7FF" font-family="${FONT}" font-size="12" font-weight="700">#${item.number}</text>`,
            body: centeredLinesSvg(item.title, 72, '#E0E7FF', [
              [16, 3, 19.5],
              [14, 4, 17],
            ]),
            pillText: 'WAITING',
            pillColor: '#C7D2FE',
          }),
        );
      }

      if (
        bot.needsYouItems.length === 0 &&
        bot.activeWorkers.length === 0 &&
        bot.waitingItemDetails.length === 0
      ) {
        actions.push('calm');
        images.set(
          'calm',
          cardSvg({
            bgTop: '#065F46',
            bgBot: '#064E3B',
            border: '#6EE7B7',
            body:
              `<circle cx="72" cy="58" r="20" fill="rgba(255,255,255,0.12)" stroke="#6EE7B7" stroke-width="3"/>` +
              `<path d="M 63 58 L 69 64 L 82 50" fill="none" stroke="#6EE7B7" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`,
            pillText: 'ALL CLEAR',
            pillColor: '#D1FAE5',
          }),
        );
      }
    } else if (this.view.kind === 'question') {
      const bot = this.findBot(this.view.botId);
      const item = bot ? this.findItem(bot, this.view.itemNumber) : undefined;
      if (!bot || !item) {
        this.view = bot ? { kind: 'bot', botId: bot.botId } : { kind: 'root' };
        this.armed = null;
        this.render(true);
        return;
      }

      const decisions = item.decisions;
      const decision = decisions[this.view.decisionIndex];

      actions.push('back');
      images.set(
        'back',
        cardSvg({
          bgTop: '#1E2430',
          bgBot: '#11151E',
          border: '#64748B',
          body: `<path d="M 84 60 L 58 60 M 69 48 L 57 60 L 69 72" fill="none" stroke="#E2E8F0" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
          pillText: 'BACK',
          pillColor: '#E2E8F0',
        }),
      );

      actions.push('readOrca');
      const qBadge =
        decisions.length > 1 ? `Q ${this.view.decisionIndex + 1}/${decisions.length}` : `#${item.number}`;
      images.set(
        'readOrca',
        cardSvg({
          bgTop: '#1E3A5F',
          bgBot: '#0F172A',
          border: '#38BDF8',
          topLeft: `<rect x="12" y="12" width="52" height="21" rx="10.5" fill="rgba(0,0,0,0.34)"/><text x="38" y="27" text-anchor="middle" fill="#7DD3FC" font-family="${FONT}" font-size="11.5" font-weight="800">${esc(qBadge)}</text>`,
          body: centeredLinesSvg(decision?.question || item.title, 72, '#F8FAFC', [
            [15.5, 3, 19],
            [13.5, 4, 16.5],
          ]),
          pillText: 'READ IN ORCA',
          pillColor: '#7DD3FC',
        }),
      );

      if (decision && decision.replies.length > 0) {
        const now = Date.now();
        decision.replies.forEach((reply, idx) => {
          const key = `opt:${idx}`;
          actions.push(key);
          const isArmed = this.armed !== null && this.armed.optionIndex === idx && this.armed.until > now;
          const isRec = reply.recommended;

          images.set(
            key,
            cardSvg({
              bgTop: isArmed ? '#16A34A' : isRec ? '#047857' : '#1E293B',
              bgBot: isArmed ? '#14532D' : isRec ? '#064E3B' : '#0F172A',
              border: isArmed ? '#FFFFFF' : isRec ? '#FDE68A' : '#60A5FA',
              borderWidth: isArmed ? 5 : isRec ? 3.5 : 2,
              borderOpacity: isArmed ? 1 : isRec ? 0.9 : 0.6,
              topLeft: `<rect x="12" y="12" width="26" height="22" rx="11" fill="rgba(0,0,0,0.35)"/><text x="25" y="27.5" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="13" font-weight="800">${idx + 1}</text>`,
              topRight: isArmed
                ? `<rect x="64" y="12" width="68" height="22" rx="11" fill="rgba(0,0,0,0.40)"/><text x="98" y="27" text-anchor="middle" fill="#BBF7D0" font-family="${FONT}" font-size="11" font-weight="800">CONFIRM</text>`
                : isRec
                  ? `<rect x="76" y="12" width="56" height="22" rx="11" fill="#F59E0B"/><text x="104" y="27" text-anchor="middle" fill="#1F2937" font-family="${FONT}" font-size="11.5" font-weight="800">★ REC</text>`
                  : '',
              body: centeredLinesSvg(reply.label, 72, '#FFFFFF', [
                [17, 3, 20],
                [14.5, 4, 17],
                [13, 4, 15.5],
              ]),
              pillText: isArmed
                ? 'TAP AGAIN TO SEND'
                : isRec
                  ? 'RECOMMENDED'
                  : `OPTION ${idx + 1}`,
              pillBg: isArmed ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.30)',
              pillColor: isArmed ? '#FFFFFF' : isRec ? '#FEF3C7' : '#CBD5E1',
            }),
          );
        });
      }

      actions.push('manual');
      images.set(
        'manual',
        cardSvg({
          bgTop: '#3B0764',
          bgBot: '#1E1B4B',
          border: '#C084FC',
          body: centeredLinesSvg('Type Custom Reply', 66, '#F3E8FF', [
            [17, 3, 21],
          ]),
          pillText: 'OPEN ORCA',
          pillColor: '#E9D5FF',
        }),
      );
    }

    for (const [key, svg] of images) {
      this.cb.emitImage(`folder:${key}`, svg);
    }

    const sig = actions.join('|');
    if (forceLayout || sig !== this.lastLayoutSig) {
      this.lastLayoutSig = sig;
      this.cb.emitLayout(actions);
    }
  }

  async onTap(action: string): Promise<void> {
    if (this.sending) return;

    if (action === 'toast') {
      this.toast = null;
      this.render(true);
      return;
    }

    if (action === 'exit') {
      this.active = false;
      this.cb.emitClose();
      return;
    }

    if (action === 'back') {
      this.armed = null;
      if (this.view.kind === 'question') {
        this.view = { kind: 'bot', botId: this.view.botId };
      } else {
        this.view = { kind: 'root' };
      }
      this.render(true);
      return;
    }

    if (action === 'urgent') {
      const bot = this.adapter.listBots().find((b) => b.needsYouItems.length > 0);
      if (!bot) return;
      const item = bot.needsYouItems[0]!;
      this.armed = null;
      this.view = {
        kind: 'question',
        botId: bot.botId,
        itemNumber: item.number,
        decisionIndex: 0,
        answers: [],
      };
      this.render(true);
      await this.revealBotHome(bot);
      return;
    }

    if (action.startsWith('bot:')) {
      const botId = action.slice(4);
      const bot = this.findBot(botId);
      if (!bot) return;
      this.armed = null;
      this.view = { kind: 'bot', botId };
      this.render(true);
      await this.revealBotHome(bot);
      return;
    }

    if (action === 'openBot' || action === 'readOrca' || action === 'manual' || action === 'calm') {
      if (this.view.kind === 'bot' || this.view.kind === 'question') {
        const bot = this.findBot(this.view.botId);
        if (bot) await this.revealBotHome(bot);
      }
      return;
    }

    if (action.startsWith('item:') && this.view.kind === 'bot') {
      const num = Number(action.slice(5));
      const bot = this.findBot(this.view.botId);
      const item = bot ? this.findItem(bot, num) : undefined;
      if (!bot || !item) return;
      this.armed = null;
      if (item.decisions.length > 0) {
        this.view = {
          kind: 'question',
          botId: bot.botId,
          itemNumber: item.number,
          decisionIndex: 0,
          answers: [],
        };
        this.render(true);
      }
      await this.revealBotHome(bot);
      return;
    }

    if (action.startsWith('wait:') && this.view.kind === 'bot') {
      const bot = this.findBot(this.view.botId);
      if (bot) await this.revealBotHome(bot);
      return;
    }

    if (action.startsWith('worker:') && this.view.kind === 'bot') {
      const idx = Number(action.slice(7));
      const bot = this.findBot(this.view.botId);
      const worker = bot?.activeWorkers[idx];
      if (!worker) return;
      await this.adapter.revealTarget(worker);
      await this.cb.raiseOrca().catch(() => {});
      return;
    }

    if (action.startsWith('opt:') && this.view.kind === 'question') {
      const idx = Number(action.slice(4));
      const bot = this.findBot(this.view.botId);
      const item = bot ? this.findItem(bot, this.view.itemNumber) : undefined;
      const decision = item?.decisions[this.view.decisionIndex];
      const reply = decision?.replies[idx];
      if (!bot || !item || !decision || !reply) return;

      const now = Date.now();
      const isAlreadyArmed =
        this.armed !== null && this.armed.optionIndex === idx && this.armed.until > now;

      if (!isAlreadyArmed) {
        this.armed = { optionIndex: idx, until: now + ARM_TTL_MS };
        this.render(false);
        return;
      }

      // Confirmed! Record answer and either advance to next decision or send to Orca.
      this.armed = null;
      const nextAnswers = [...this.view.answers, { question: decision.question, reply: reply.label }];
      if (this.view.decisionIndex + 1 < item.decisions.length) {
        this.view = {
          ...this.view,
          decisionIndex: this.view.decisionIndex + 1,
          answers: nextAnswers,
        };
        this.render(true);
        return;
      }

      const chatId = item.chatId || bot.homeChatId;
      if (!chatId) {
        this.toast = { text: 'No chat ID', ok: false, until: Date.now() + TOAST_MS };
        this.render(true);
        return;
      }

      const body =
        nextAnswers.length === 1
          ? `Re: item #${item.number} ("${item.title}"):\n${nextAnswers[0]!.reply}`
          : `Re: item #${item.number} ("${item.title}"):\n` +
            nextAnswers.map((a, i) => `${i + 1}. ${a.question}\n-> ${a.reply}`).join('\n');

      this.sending = true;
      this.cb.log(`folder: sending reply for item #${item.number} to bot ${bot.botName}`);
      try {
        const ok = await this.adapter.sendAgentReply(chatId, body, bot.environment);
        this.toast = {
          text: ok ? `Sent #${item.number}!` : 'Send failed',
          ok,
          until: Date.now() + TOAST_MS,
        };
        this.view = { kind: 'bot', botId: bot.botId };
        this.render(true);
        await this.cb.refreshOrca();
      } finally {
        this.sending = false;
      }
    }
  }

  private async revealBotHome(bot: BotSummaryMeta): Promise<void> {
    await this.adapter.revealTarget({
      worktreeId: bot.homeWorktreeId,
      tabId: bot.homeTabId,
      leafId: bot.homeLeafId,
      hostId: bot.homeExecutionHostId,
    });
    await this.cb.raiseOrca().catch(() => {});
  }
}
