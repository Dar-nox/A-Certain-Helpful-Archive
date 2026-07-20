/**
 * Demo data for the app shell.
 *
 * This is the mockup's world (acha-ui-mockup.html) transcribed as typed data so
 * every pane, overlay and legend renders with **zero backend**. Convex swaps in
 * later behind the same shapes; nothing here should grow app logic.
 *
 * IMPORTANT (spec §4): faction colours are *campaign data*, not theme tokens.
 * A vault owns its own faction palette, so these hexes live here rather than in
 * theme.css — adding `--color-bellato` would wrongly imply a global meaning.
 */
import type { EdgeStatus, NodeType } from '@/graph/types';

/* -------------------------------------------------------------------------- */
/* Vault                                                                      */
/* -------------------------------------------------------------------------- */

/** Stand-in id until Convex issues real `Id<'vaults'>` values. */
export const DEMO_VAULT_ID = 'demo-vault' as const;

/**
 * The example world's faction identity colours (mockup `--bellato`,
 * `--holycora`, `--accretia`). Per-campaign and user-editable in the real app.
 */
export const factionPalette = {
  bellato: '#B8654F',
  holycora: '#CDBB8C',
  accretia: '#7089A0',
} as const;

export type FactionKey = keyof typeof factionPalette;

/* -------------------------------------------------------------------------- */
/* Nodes                                                                      */
/* -------------------------------------------------------------------------- */

export type Visibility = 'gm_only' | 'shared';

export interface DemoNode {
  id: string;
  title: string;
  type: NodeType;
  /** Groups the file tree. Mirrors the planned `nodes.folderPath` field. */
  folderPath: string;
  visibility: Visibility;
  /**
   * Explicit identity colour. Set only for faction nodes, which draw from the
   * campaign palette instead of a type token; everything else resolves from
   * `type` via `nodeTypeColorVar`.
   */
  identityColor?: string;
  /** Free-form key/value pills shown above the note body. */
  fields?: { label: string; value: string }[];
}

/**
 * Type colour lookup as **CSS variable references**, so the palette stays owned
 * by theme.css and a token change propagates without touching TS. Faction is
 * absent on purpose — see `nodeColor`.
 */
const NODE_TYPE_COLOR_VAR: Record<Exclude<NodeType, 'faction'>, string> = {
  character: 'var(--color-character)',
  location: 'var(--color-location)',
  item: 'var(--color-item)',
  event: 'var(--color-session)',
  session: 'var(--color-session)',
  custom: 'var(--color-text-dim)',
};

/**
 * Resolve a node's identity colour (spec §4, axis 1).
 * Faction nodes MUST carry their own `identityColor`; if one is missing we fall
 * back to dim ink rather than inventing a "faction hue" that would lie about
 * which campaign the node belongs to.
 */
export function nodeColor(node: Pick<DemoNode, 'type' | 'identityColor'>): string {
  if (node.identityColor) return node.identityColor;
  if (node.type === 'faction') return 'var(--color-text-dim)';
  return NODE_TYPE_COLOR_VAR[node.type];
}

export const demoNodes: DemoNode[] = [
  {
    id: 'luka',
    title: 'Luka',
    type: 'character',
    folderPath: 'Characters',
    visibility: 'shared',
    fields: [
      { label: 'Faction', value: 'Bellato Federation' },
      { label: 'Role', value: 'Academy Trainee' },
      { label: 'Status', value: 'Alive' },
    ],
  },
  {
    id: 'ilay',
    title: 'Ilay',
    type: 'character',
    folderPath: 'Characters',
    visibility: 'shared',
  },
  {
    id: 'vos',
    title: 'Warden Vos',
    type: 'character',
    folderPath: 'Characters',
    visibility: 'gm_only',
  },
  {
    id: 'bellato',
    title: 'Bellato Federation',
    type: 'faction',
    folderPath: 'Factions',
    visibility: 'shared',
    identityColor: factionPalette.bellato,
  },
  {
    id: 'holycora',
    title: 'Holy Cora Alliance',
    type: 'faction',
    folderPath: 'Factions',
    visibility: 'shared',
    identityColor: factionPalette.holycora,
  },
  {
    id: 'accretia',
    title: 'Accretia Empire',
    type: 'faction',
    folderPath: 'Factions',
    visibility: 'shared',
    identityColor: factionPalette.accretia,
  },
  {
    id: 'academy',
    title: 'The Academy',
    type: 'location',
    folderPath: 'Locations',
    visibility: 'shared',
  },
  {
    id: 'sunken-vault',
    title: 'Sunken Vault',
    type: 'location',
    folderPath: 'Locations',
    visibility: 'gm_only',
  },
  {
    id: 'session-12',
    title: 'Session 12 — The Vault',
    type: 'session',
    folderPath: 'Sessions',
    visibility: 'shared',
  },
];

/** Folder order for the tree. Explicit so it doesn't drift with array order. */
export const demoFolderOrder: string[] = ['Characters', 'Factions', 'Locations', 'Sessions'];

/* -------------------------------------------------------------------------- */
/* Edges                                                                      */
/* -------------------------------------------------------------------------- */

export interface DemoEdge {
  id: string;
  source: string;
  target: string;
  /** Relation type. Rendered as a LABEL — never as hue (spec §4). */
  label: string;
  status: EdgeStatus;
  visibility: Visibility;
}

export const demoEdges: DemoEdge[] = [
  { id: 'e1', source: 'luka', target: 'ilay', label: 'rival_of', status: 'confirmed', visibility: 'shared' },
  { id: 'e2', source: 'luka', target: 'bellato', label: 'member_of', status: 'confirmed', visibility: 'shared' },
  { id: 'e3', source: 'luka', target: 'academy', label: 'studies_at', status: 'confirmed', visibility: 'shared' },
  { id: 'e4', source: 'vos', target: 'luka', label: 'mentor_of', status: 'proposed', visibility: 'gm_only' },
  { id: 'e5', source: 'luka', target: 'signal-token', label: 'carries', status: 'proposed', visibility: 'shared' },
  { id: 'e6', source: 'bellato', target: 'academy', label: 'controls', status: 'confirmed', visibility: 'shared' },
];

/* -------------------------------------------------------------------------- */
/* Initiative tracker                                                         */
/* -------------------------------------------------------------------------- */

export interface DemoCombatant {
  id: string;
  name: string;
  /** 1-based turn order. */
  order: number;
  /** Absent for gm_only combatants — the UI shows a 🔒 in place of HP. */
  hp?: { current: number; max: number };
  visibility: Visibility;
}

export const demoInitiative: DemoCombatant[] = [
  { id: 'i1', name: 'Ilay', order: 1, hp: { current: 18, max: 22 }, visibility: 'shared' },
  { id: 'i2', name: 'Luka', order: 2, hp: { current: 11, max: 16 }, visibility: 'shared' },
  { id: 'i3', name: 'Sentinel', order: 3, visibility: 'gm_only' },
];

/** Whose turn it is. */
export const demoActiveCombatantId = 'i1';

export const demoSessionTitle = 'Session 12';

/* -------------------------------------------------------------------------- */
/* AI suggestions                                                             */
/* -------------------------------------------------------------------------- */

/**
 * A single line in the AI sticky note's diff.
 *
 * Nothing here is canon: proposals sit in `status: 'proposed'` until a human
 * accepts them (spec §2b — AI organizes, it never invents).
 */
export type DemoSuggestion =
  | { kind: 'edge'; id: string; source: string; label: string; target: string }
  | { kind: 'node'; id: string; title: string; nodeType: NodeType }
  | { kind: 'conflict'; id: string; detail: string };

export const demoSuggestions: DemoSuggestion[] = [
  { kind: 'edge', id: 's1', source: 'Luka', label: 'mentor_of ←', target: 'Vos' },
  { kind: 'node', id: 's2', title: 'signal-token', nodeType: 'item' },
  { kind: 'conflict', id: 's3', detail: '"Alive" here vs "captured" in Session 12.' },
];

export type AiMode = 'organizer' | 'creative';

/* -------------------------------------------------------------------------- */
/* Presence + tabs (top bar)                                                  */
/* -------------------------------------------------------------------------- */

export interface DemoPeer {
  id: string;
  /** Two-letter monogram shown in the avatar blob. */
  initials: string;
  name: string;
  color: string;
  online: boolean;
}

export const demoPeers: DemoPeer[] = [
  { id: 'p1', initials: 'GM', name: 'Gamemaster', color: factionPalette.bellato, online: true },
  { id: 'p2', initials: 'IL', name: 'Ilay', color: factionPalette.accretia, online: true },
  { id: 'p3', initials: 'MK', name: 'Mika', color: 'var(--color-location)', online: false },
];

export interface DemoTab {
  id: string;
  title: string;
  /** 'note' tabs open in the editor; 'graph' tabs are saved graph views. */
  kind: 'note' | 'graph';
  unsaved?: boolean;
  closable?: boolean;
}

/** Tab *groups* map to the mockup's dashed-divided clusters. */
export interface DemoTabGroup {
  id: string;
  tabs: DemoTab[];
  activeTabId: string;
}

export const demoTabGroups: DemoTabGroup[] = [
  {
    id: 'g1',
    activeTabId: 't1',
    tabs: [
      { id: 't1', title: 'Luka', kind: 'note', unsaved: true },
      { id: 't2', title: 'Bellato Federation', kind: 'note', closable: true },
    ],
  },
  {
    id: 'g2',
    activeTabId: 't3',
    tabs: [{ id: 't3', title: '⨳ Graph — around Luka', kind: 'graph', closable: true }],
  },
];
