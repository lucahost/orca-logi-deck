import { KeyTheme, type DeckState, type InfoModel, type SlotView } from '@orca-agent-deck/core';
import type { BotSummaryMeta } from './chat-bot-adapter.ts';

const FONT = 'Helvetica Neue, Helvetica, Arial, sans-serif';

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

interface CardPalette {
  bgTop: string;
  bgBot: string;
  border: string;
  text: string;
  pillBg: string;
  pillText: string;
  accent: string;
}

function statePalette(state: DeckState, theme: KeyTheme, highContrast: boolean): CardPalette {
  const flat = theme === KeyTheme.Classic;
  switch (state) {
    case 'needs_input':
      return {
        bgTop: highContrast ? '#F59E0B' : '#EA580C',
        bgBot: flat ? '#EA580C' : '#9A3412',
        border: '#FDE68A',
        text: '#FFFFFF',
        pillBg: 'rgba(0,0,0,0.34)',
        pillText: '#FEF3C7',
        accent: '#FDE68A',
      };
    case 'error':
      return {
        bgTop: '#DC2626',
        bgBot: flat ? '#DC2626' : '#7F1D1D',
        border: '#FCA5A5',
        text: '#FFFFFF',
        pillBg: 'rgba(0,0,0,0.35)',
        pillText: '#FEE2E2',
        accent: '#FCA5A5',
      };
    case 'awaiting_reply':
      return {
        bgTop: '#7C3AED',
        bgBot: flat ? '#7C3AED' : '#4C1D95',
        border: '#DDD6FE',
        text: '#FFFFFF',
        pillBg: 'rgba(0,0,0,0.32)',
        pillText: '#EDE9FE',
        accent: '#DDD6FE',
      };
    case 'working':
      return {
        bgTop: '#2563EB',
        bgBot: flat ? '#2563EB' : '#1E3A8A',
        border: '#93C5FD',
        text: '#FFFFFF',
        pillBg: 'rgba(0,0,0,0.30)',
        pillText: '#DBEAFE',
        accent: '#93C5FD',
      };
    case 'completed':
      return {
        bgTop: '#059669',
        bgBot: flat ? '#059669' : '#065F46',
        border: '#6EE7B7',
        text: '#FFFFFF',
        pillBg: 'rgba(0,0,0,0.28)',
        pillText: '#D1FAE5',
        accent: '#6EE7B7',
      };
    case 'cancelled':
      return {
        bgTop: '#475569',
        bgBot: flat ? '#475569' : '#1E293B',
        border: '#94A3B8',
        text: '#F1F5F9',
        pillBg: 'rgba(0,0,0,0.30)',
        pillText: '#CBD5E1',
        accent: '#CBD5E1',
      };
    case 'idle':
      return {
        bgTop: '#1F2937',
        bgBot: flat ? '#1F2937' : '#111827',
        border: '#4B5563',
        text: '#F3F4F6',
        pillBg: 'rgba(255,255,255,0.10)',
        pillText: '#9CA3AF',
        accent: '#9CA3AF',
      };
    case 'offline':
    case 'unreachable':
      return {
        bgTop: '#27272A',
        bgBot: flat ? '#27272A' : '#18181B',
        border: '#52525B',
        text: '#D4D4D8',
        pillBg: 'rgba(255,255,255,0.08)',
        pillText: '#A1A1AA',
        accent: '#A1A1AA',
      };
    case 'unmapped':
    default:
      return {
        bgTop: '#151922',
        bgBot: flat ? '#151922' : '#0D1017',
        border: '#2B3344',
        text: '#94A3B8',
        pillBg: 'rgba(255,255,255,0.07)',
        pillText: '#64748B',
        accent: '#64748B',
      };
  }
}

/** Approximate glyph width in em for Helvetica Neue Bold so lines fit cleanly inside 124px width. */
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

function wrapText(text: string, fontSize: number, maxWidth: number, maxLines: number): string[] {
  const tokens = text.match(/[^\s._/-]+[._/-]?|\s+/g) ?? [text];
  const lines: string[] = [];
  let cur = '';

  const pushLine = (line: string) => {
    const trimmed = line.trim();
    if (trimmed) lines.push(trimmed);
  };

  for (let tok of tokens) {
    if (tok.trim() === '') {
      if (cur && !cur.endsWith(' ')) cur += ' ';
      continue;
    }
    while (measure(tok, fontSize) > maxWidth) {
      if (cur.trim()) {
        pushLine(cur);
        cur = '';
      }
      let cut = tok.length - 1;
      while (cut > 1 && measure(tok.slice(0, cut), fontSize) > maxWidth) cut--;
      pushLine(tok.slice(0, cut));
      tok = tok.slice(cut);
    }
    if (measure((cur + tok).trim(), fontSize) <= maxWidth) {
      cur += tok;
    } else {
      pushLine(cur);
      cur = tok;
    }
  }
  pushLine(cur);

  if (lines.length <= maxLines) return lines;
  const clipped = lines.slice(0, maxLines);
  let last = clipped[maxLines - 1]!;
  while (last.length > 1 && measure(`${last}…`, fontSize) > maxWidth) {
    last = last.slice(0, -1);
  }
  clipped[maxLines - 1] = `${last.replace(/[\s._/-]+$/, '')}…`;
  return clipped;
}

function fitTitle(text: string): { lines: string[]; fontSize: number; lineHeight: number } {
  const clean = text.trim() || 'Orca';
  const maxWidth = 122;
  for (const [fontSize, maxLines, lineHeight] of [
    [25, 2, 29],
    [21, 3, 25],
    [18, 3, 22],
    [16, 3, 19],
  ] as const) {
    const lines = wrapText(clean, fontSize, maxWidth, maxLines);
    const fitsWithoutEllipsis = !lines[lines.length - 1]?.endsWith('…');
    if (fitsWithoutEllipsis || fontSize === 16) {
      return { lines, fontSize, lineHeight };
    }
  }
  return { lines: [clean.slice(0, 12)], fontSize: 16, lineHeight: 19 };
}

function renderStatusGlyph(state: DeckState, accent: string, spin: number): string {
  // Top-right 22x22 glyph centered at (120, 24)
  if (state === 'working') {
    const angle = (spin % 8) * 45;
    return (
      `<g transform="translate(120 24)">` +
      `<circle r="9" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="3"/>` +
      `<g transform="rotate(${angle})">` +
      `<path d="M 0 -9 A 9 9 0 0 1 9 0" fill="none" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>` +
      `</g></g>`
    );
  }
  if (state === 'needs_input') {
    return (
      `<g transform="translate(120 24)">` +
      `<circle r="11" fill="${accent}"/>` +
      `<rect x="-1.8" y="-6.2" width="3.6" height="7.4" rx="1.6" fill="#7C2D12"/>` +
      `<circle cx="0" cy="4.8" r="2" fill="#7C2D12"/>` +
      `</g>`
    );
  }
  if (state === 'error') {
    return (
      `<g transform="translate(120 24)">` +
      `<circle r="10.5" fill="${accent}"/>` +
      `<path d="M -4 -4 L 4 4 M 4 -4 L -4 4" stroke="#7F1D1D" stroke-width="2.8" stroke-linecap="round"/>` +
      `</g>`
    );
  }
  if (state === 'awaiting_reply') {
    return (
      `<g transform="translate(120 24)">` +
      `<circle r="10.5" fill="${accent}"/>` +
      `<text x="0" y="5" text-anchor="middle" fill="#4C1D95" font-family="${FONT}" font-size="15" font-weight="800">?</text>` +
      `</g>`
    );
  }
  if (state === 'completed') {
    return (
      `<g transform="translate(120 24)">` +
      `<circle r="9.5" fill="rgba(0,0,0,0.22)"/>` +
      `<path d="M -4.5 0.5 L -1.2 3.8 L 5 -3.5" fill="none" stroke="${accent}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>` +
      `</g>`
    );
  }
  return '';
}

function cardFrame(
  pal: CardPalette,
  theme: KeyTheme,
  focused: boolean,
  highContrast: boolean,
): string {
  const flat = theme === KeyTheme.Classic;
  const jewel = theme === KeyTheme.Jewel;
  const defs = flat
    ? ''
    : `<defs>` +
      `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="0%" stop-color="${pal.bgTop}"/>` +
      `<stop offset="100%" stop-color="${pal.bgBot}"/>` +
      `</linearGradient>` +
      (jewel
        ? `<linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">` +
          `<stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.24"/>` +
          `<stop offset="55%" stop-color="#FFFFFF" stop-opacity="0.03"/>` +
          `<stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>` +
          `</linearGradient>`
        : '') +
      `</defs>`;

  const bgFill = flat ? pal.bgTop : 'url(#bg)';
  const gloss = jewel
    ? `<path d="M 0 0 L 144 0 L 144 58 Q 72 78 0 58 Z" fill="url(#gloss)"/>`
    : '';
  const borderColor = focused ? '#FFFFFF' : pal.border;
  const borderWidth = focused ? 6 : highContrast ? 4 : 2;
  const inset = borderWidth / 2;

  return (
    defs +
    `<rect x="0" y="0" width="144" height="144" fill="${bgFill}"/>` +
    gloss +
    `<rect x="${inset}" y="${inset}" width="${144 - borderWidth}" height="${144 - borderWidth}" rx="18" fill="none" stroke="${borderColor}" stroke-width="${borderWidth}" stroke-opacity="${focused ? 0.96 : 0.45}"/>`
  );
}

export interface MxPaneRenderOpts {
  keyNumber: number;
  view: SlotView;
  botMeta?: BotSummaryMeta;
  theme: KeyTheme;
  highContrast: boolean;
  spin: number;
  hint?: string;
}

/**
 * Full-bleed 144x144 SVG tailored for the Logi MX Creative Keypad's 116x116 backlit LCD buttons.
 * Prioritizes instant state color recognition + bold legible Bot/Pane name + clear Needs-You badge.
 */
export function renderMxPaneKey(opts: MxPaneRenderOpts): string {
  const { view, botMeta, theme, highContrast, spin, hint } = opts;
  const pal = statePalette(view.state, theme, highContrast);

  if (view.state === 'unmapped') {
    const label = hint || `Slot ${opts.keyNumber}`;
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
      cardFrame(pal, theme, false, highContrast) +
      `<text x="72" y="68" text-anchor="middle" fill="#CBD5E1" font-family="${FONT}" font-size="22" font-weight="700">${esc(label)}</text>` +
      `<text x="72" y="98" text-anchor="middle" fill="#64748B" font-family="${FONT}" font-size="14" font-weight="600">Hold to assign</text>` +
      `</svg>`
    );
  }

  const displayName = hint || view.label;
  const { lines, fontSize, lineHeight } = fitTitle(displayName);

  // Center the title block cleanly between y=36 (below top glyph) and y=106 (above bottom pill).
  const totalHeight = lines.length * lineHeight;
  const firstY = 71 - totalHeight / 2 + fontSize * 0.82;
  const titleSvg = lines
    .map(
      (line, i) =>
        `<text x="72" y="${(firstY + i * lineHeight).toFixed(1)}" text-anchor="middle" fill="${pal.text}" font-family="${FONT}" font-size="${fontSize}" font-weight="700">${esc(line)}</text>`,
    )
    .join('');

  // Top-left subtle badge: urgent count pill or active worker count or remote host.
  let topLeft = '';
  if (botMeta && botMeta.needsYouCount > 0) {
    topLeft =
      `<rect x="12" y="13" width="40" height="22" rx="11" fill="rgba(0,0,0,0.34)"/>` +
      `<text x="32" y="29" text-anchor="middle" fill="#FEF3C7" font-family="${FONT}" font-size="13" font-weight="800">${botMeta.needsYouCount}!</text>`;
  } else if (botMeta && botMeta.workingChildren > 1) {
    topLeft =
      `<rect x="12" y="13" width="44" height="22" rx="11" fill="rgba(0,0,0,0.30)"/>` +
      `<text x="34" y="29" text-anchor="middle" fill="#DBEAFE" font-family="${FONT}" font-size="12" font-weight="700">${botMeta.workingChildren} run</text>`;
  } else if (view.host) {
    const h = view.host.length > 8 ? `${view.host.slice(0, 7)}…` : view.host;
    topLeft =
      `<rect x="12" y="13" width="60" height="20" rx="10" fill="rgba(0,0,0,0.28)"/>` +
      `<text x="42" y="27" text-anchor="middle" fill="${pal.pillText}" font-family="${FONT}" font-size="11" font-weight="700">${esc(h)}</text>`;
  }

  // Bottom status pill.
  let statusText = view.line2 || view.state;
  if (botMeta && botMeta.needsYouCount > 0) {
    statusText = botMeta.needsYouCount === 1 ? '1 NEEDS YOU' : `${botMeta.needsYouCount} NEEDS YOU`;
  } else if (view.state === 'needs_input') {
    statusText = 'NEEDS YOU';
  } else if (view.state === 'awaiting_reply') {
    statusText = 'AWAITING REPLY';
  } else if (view.state === 'error') {
    statusText = 'ERROR';
  } else if (view.state === 'working') {
    statusText =
      botMeta && botMeta.workingChildren > 1
        ? `WORKING · ${botMeta.workingChildren}`
        : 'WORKING';
  } else if (view.state === 'completed') {
    statusText = view.line2 && view.line2 !== 'done' ? view.line2 : 'done';
  } else if (view.state === 'cancelled') {
    statusText = 'stopped';
  }

  if (statusText.length > 16) statusText = `${statusText.slice(0, 15)}…`;

  const bottomPill =
    `<rect x="14" y="110" width="116" height="23" rx="11.5" fill="${pal.pillBg}"/>` +
    `<text x="72" y="126" text-anchor="middle" fill="${pal.pillText}" font-family="${FONT}" font-size="12.5" font-weight="700" letter-spacing="0.4">${esc(statusText)}</text>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
    cardFrame(pal, theme, Boolean(view.focused), highContrast) +
    topLeft +
    renderStatusGlyph(view.state, pal.accent, spin) +
    titleSvg +
    bottomPill +
    `</svg>`
  );
}

/** Full-bleed Attention key: giant number + vivid color when anything needs you. */
export function renderMxAttentionKey(
  urgent: number,
  finished: number,
  orcaDown: boolean,
  theme: KeyTheme,
  highContrast: boolean,
): string {
  const state: DeckState = orcaDown
    ? 'error'
    : urgent > 0
      ? 'needs_input'
      : finished > 0
        ? 'completed'
        : 'idle';
  const pal = statePalette(state, theme, highContrast);

  if (orcaDown) {
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
      cardFrame(pal, theme, false, highContrast) +
      `<text x="72" y="34" text-anchor="middle" fill="${pal.pillText}" font-family="${FONT}" font-size="12" font-weight="700" letter-spacing="1.2">ATTENTION</text>` +
      `<text x="72" y="84" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="30" font-weight="800">OFF</text>` +
      `<rect x="16" y="110" width="112" height="23" rx="11.5" fill="${pal.pillBg}"/>` +
      `<text x="72" y="126" text-anchor="middle" fill="${pal.pillText}" font-family="${FONT}" font-size="12" font-weight="700">ORCA OFFLINE</text>` +
      `</svg>`
    );
  }

  if (urgent > 0) {
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
      cardFrame(pal, theme, false, highContrast) +
      `<text x="72" y="31" text-anchor="middle" fill="#FEF3C7" font-family="${FONT}" font-size="12" font-weight="800" letter-spacing="1.2">ATTENTION</text>` +
      `<text x="72" y="92" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="58" font-weight="800">${urgent}</text>` +
      `<rect x="16" y="110" width="112" height="23" rx="11.5" fill="${pal.pillBg}"/>` +
      `<text x="72" y="126" text-anchor="middle" fill="#FEF3C7" font-family="${FONT}" font-size="12.5" font-weight="800" letter-spacing="0.5">NEEDS YOU</text>` +
      `</svg>`
    );
  }

  if (finished > 0) {
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
      cardFrame(pal, theme, false, highContrast) +
      `<text x="72" y="31" text-anchor="middle" fill="#D1FAE5" font-family="${FONT}" font-size="12" font-weight="700" letter-spacing="1.2">FINISHED</text>` +
      `<text x="72" y="92" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="56" font-weight="800">${finished}</text>` +
      `<rect x="16" y="110" width="112" height="23" rx="11.5" fill="${pal.pillBg}"/>` +
      `<text x="72" y="126" text-anchor="middle" fill="#D1FAE5" font-family="${FONT}" font-size="12" font-weight="700">TAP TO VIEW</text>` +
      `</svg>`
    );
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
    cardFrame(pal, theme, false, highContrast) +
    `<text x="72" y="31" text-anchor="middle" fill="#94A3B8" font-family="${FONT}" font-size="12" font-weight="700" letter-spacing="1.2">ATTENTION</text>` +
    `<circle cx="72" cy="70" r="22" fill="rgba(16,185,129,0.16)" stroke="#34D399" stroke-width="3"/>` +
    `<path d="M 62 70 L 69 77 L 83 62" fill="none" stroke="#34D399" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<rect x="18" y="110" width="108" height="23" rx="11.5" fill="rgba(255,255,255,0.08)"/>` +
    `<text x="72" y="126" text-anchor="middle" fill="#9CA3AF" font-family="${FONT}" font-size="12" font-weight="700">ALL CLEAR</text>` +
    `</svg>`
  );
}

/** Full-bleed Status key: crisp health readout without wasted bottom label. */
export function renderMxStatusKey(
  model: InfoModel,
  theme: KeyTheme,
  highContrast: boolean,
): string {
  const state: DeckState =
    model.tone === 'error'
      ? 'error'
      : model.tone === 'warn'
        ? 'needs_input'
        : model.tone === 'ok'
          ? 'completed'
          : 'idle';
  const pal = statePalette(state, theme, highContrast);
  const val = (model.value || 'OK').slice(0, 8);
  const caption = (model.caption || '').slice(0, 16);
  const bigSize = val.length <= 3 ? 46 : val.length <= 5 ? 34 : 26;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">` +
    cardFrame(pal, theme, false, highContrast) +
    `<text x="72" y="31" text-anchor="middle" fill="${pal.pillText}" font-family="${FONT}" font-size="12" font-weight="700" letter-spacing="1.2">ORCA STATUS</text>` +
    `<text x="72" y="87" text-anchor="middle" fill="#FFFFFF" font-family="${FONT}" font-size="${bigSize}" font-weight="800">${esc(val)}</text>` +
    `<rect x="14" y="110" width="116" height="23" rx="11.5" fill="${pal.pillBg}"/>` +
    `<text x="72" y="126" text-anchor="middle" fill="${pal.pillText}" font-family="${FONT}" font-size="12" font-weight="700">${esc(caption)}</text>` +
    `</svg>`
  );
}
