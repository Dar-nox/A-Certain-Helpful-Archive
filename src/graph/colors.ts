/**
 * Design-token resolution for the graph canvas.
 *
 * Canvas cannot use `var(--color-character)` — it needs literal colour strings.
 * We resolve the tokens from the live stylesheet exactly once and memoize, so
 * the palette stays single-sourced in `src/styles/theme.css` (never duplicated
 * as hex literals here) without paying a getComputedStyle per frame.
 * getComputedStyle forces style recalc; calling it in a rAF loop is a
 * well-known jank source.
 */
import type { EdgeStatus, NodeType } from './types';

export interface GraphPalette {
  bg: string;
  panelAlt: string;
  border: string;
  text: string;
  textDim: string;
  character: string;
  location: string;
  item: string;
  session: string;
  ai: string;
  confirm: string;
  warn: string;
  fontHand: string;
}

/** Fallbacks match theme.css verbatim; used only if the sheet has not loaded. */
const FALLBACK: GraphPalette = {
  bg: '#ede3ce',
  panelAlt: '#e7dcc0',
  border: '#c7b98f',
  text: '#493f30',
  textDim: '#8a7c60',
  character: '#c9a15a',
  location: '#7fa394',
  item: '#b79b71',
  session: '#9c8aa5',
  ai: '#a08cb5',
  confirm: '#7c9464',
  warn: '#c98a4f',
  fontHand: "'Kalam', cursive",
};

let cached: GraphPalette | null = null;

/** Read one custom property off :root, falling back if it is empty/unsupported. */
function readToken(style: CSSStyleDeclaration, name: string, fallback: string): string {
  const value = style.getPropertyValue(name).trim();
  return value.length > 0 ? value : fallback;
}

/**
 * Resolve the palette once per document. Call `resetPalette()` if the app ever
 * gains runtime theme switching — otherwise this is a permanent memo by design.
 */
export function getPalette(): GraphPalette {
  if (cached) return cached;
  if (typeof window === 'undefined') return FALLBACK;

  const style = getComputedStyle(document.documentElement);
  cached = {
    bg: readToken(style, '--color-bg', FALLBACK.bg),
    panelAlt: readToken(style, '--color-panel-alt', FALLBACK.panelAlt),
    border: readToken(style, '--color-border', FALLBACK.border),
    text: readToken(style, '--color-text', FALLBACK.text),
    textDim: readToken(style, '--color-text-dim', FALLBACK.textDim),
    character: readToken(style, '--color-character', FALLBACK.character),
    location: readToken(style, '--color-location', FALLBACK.location),
    item: readToken(style, '--color-item', FALLBACK.item),
    session: readToken(style, '--color-session', FALLBACK.session),
    ai: readToken(style, '--color-ai', FALLBACK.ai),
    confirm: readToken(style, '--color-confirm', FALLBACK.confirm),
    warn: readToken(style, '--color-warn', FALLBACK.warn),
    fontHand: readToken(style, '--font-hand', FALLBACK.fontHand),
  };
  return cached;
}

/** Drop the memo (theme switch / tests). */
export function resetPalette(): void {
  cached = null;
}

/**
 * Node fill = identity (spec §4, axis 1).
 *
 * Faction nodes are the deliberate exception: their colour is per-campaign data
 * (`vaults.factionPalette` -> `nodes.factionColor`), NOT a global token, so a
 * faction cannot be given a hardcoded hue here. If a faction node arrives
 * without a colour we fall back to the neutral border tone rather than
 * inventing an identity for it.
 */
export function nodeFill(type: NodeType, factionColor?: string | null): string {
  const p = getPalette();
  if (factionColor) return factionColor;
  switch (type) {
    case 'character':
      return p.character;
    case 'location':
      return p.location;
    case 'item':
      return p.item;
    case 'event':
    case 'session':
      return p.session;
    case 'faction':
      return p.border; // no identity colour supplied — stay neutral
    case 'custom':
    default:
      return p.textDim;
  }
}

/** Edge hue = STATUS, and only status (spec §4, axis 2). */
export function edgeStroke(status: EdgeStatus): string {
  const p = getPalette();
  switch (status) {
    case 'confirmed':
      return p.confirm;
    case 'proposed':
      return p.ai;
    case 'conflict':
      return p.warn;
    default:
      return p.textDim;
  }
}

/** Stroke widths per status: conflict reads heavier so contradictions shout. */
export function edgeWidth(status: EdgeStatus): number {
  switch (status) {
    case 'confirmed':
      return 2.4;
    case 'proposed':
      return 2;
    case 'conflict':
      return 3.2;
    default:
      return 2;
  }
}

/** Dash pattern per status. `proposed` is dashed; canon is solid. */
export function edgeDash(status: EdgeStatus): number[] | undefined {
  return status === 'proposed' ? [5, 5] : undefined;
}
