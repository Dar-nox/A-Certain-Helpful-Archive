import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { authTables } from '@convex-dev/auth/server';

/**
 * ACHA Convex schema — spec §6.
 *
 * Two fields carry the whole security model:
 *   - `nodes.visibility`  : 'gm_only' | 'shared'
 *   - `edges.visibility`  : 'gm_only' | 'shared'
 *
 * ...plus one derived field that does not appear in the spec's shape sketch but
 * is required to make the rule enforceable cheaply:
 *   - `edges.effectiveVisibility`
 *
 * See `convex/model/edges.ts` for the derivation and the rationale. Short
 * version: an edge is only visible to a player if the edge AND both endpoint
 * nodes are shared, and we denormalize that answer onto the edge so a player
 * read is one indexed range scan rather than an N+1 join over endpoints.
 */

/** Visibility is a two-state enum everywhere it appears. Never a boolean —
 *  booleans invite `!isSecret` inversions that read wrong at a glance. */
export const visibility = v.union(v.literal('gm_only'), v.literal('shared'));

/** Node type drives fill colour in the graph (spec §4, axis 1). */
export const nodeType = v.union(
  v.literal('character'),
  v.literal('faction'),
  v.literal('location'),
  v.literal('item'),
  v.literal('event'),
  v.literal('session'),
  v.literal('custom'),
);

/** Edge status drives the diff-review UX and edge hue (spec §4, axis 2). */
export const edgeStatus = v.union(
  v.literal('proposed'),
  v.literal('confirmed'),
  v.literal('rejected'),
);

/** Where an edge came from. AI-authored edges land as 'proposed' and must be
 *  accepted by a human before they are canon (spec §2b hard rule). */
export const edgeSource = v.union(v.literal('ai'), v.literal('manual'));

/** Vault membership role. A player NEVER gets GM data server-side, regardless
 *  of any client-side toggle (spec §2d). */
export const memberRole = v.union(v.literal('gm'), v.literal('player'));

export default defineSchema({
  // Convex Auth's own tables (users, authAccounts, authSessions, ...).
  ...authTables,

  nodes: defineTable({
    vaultId: v.id('vaults'),
    title: v.string(),
    type: nodeType,
    /** Markdown body. May contain `:::gm ... :::` blocks, which are stripped
     *  server-side for player reads — see `convex/lib/visibility.ts`. */
    content: v.string(),
    /** e.g. '/Characters' — the file explorer's folder tree is derived from this. */
    folderPath: v.string(),
    tags: v.array(v.string()),
    visibility,
    /** Faction identity colour (spec §4). Set on faction nodes; also used as an
     *  allegiance accent ring on characters tied to a faction. */
    factionColor: v.optional(v.string()),
    /** Structured per-type fields (character -> Role/Faction/HP, etc.). Free-form
     *  by design: the per-type field set is user-extensible. */
    fields: v.optional(v.record(v.string(), v.string())),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    // The player read path: range-scan [vaultId, 'shared'] and nothing else.
    .index('by_vault_visibility', ['vaultId', 'visibility'])
    .index('by_vault_folder', ['vaultId', 'folderPath']),

  edges: defineTable({
    vaultId: v.id('vaults'),
    sourceId: v.id('nodes'),
    targetId: v.id('nodes'),
    /** 'rival_of' | 'member_of' | 'rules_over' | ... Relation type is conveyed by
     *  this label, never by hue (spec §4). Vocabulary is suggested, not enforced. */
    relationLabel: v.string(),
    status: edgeStatus,
    source: edgeSource,
    /** The GM's stated intent for this edge. NOT what queries filter on. */
    visibility,
    /**
     * DERIVED — do not set by hand. `computeEffectiveVisibility(edge, src, tgt)`.
     * 'gm_only' if the edge OR either endpoint node is gm_only.
     *
     * Why this exists: a `shared` edge pointing at a `gm_only` node leaks the
     * secret node's existence (a player sees a dangling edge and infers "there is
     * something here I can't see", plus the raw endpoint Id). Filtering on
     * `visibility` alone is the single most tempting wrong simplification in this
     * codebase. Queries filter on THIS field.
     */
    effectiveVisibility: visibility,
    /** AI confidence 0..1. Only present when source === 'ai'. */
    confidence: v.optional(v.number()),
    createdAt: v.number(),
  })
    // The player read path for edges.
    .index('by_vault_effvis', ['vaultId', 'effectiveVisibility'])
    // Used to recompute effectiveVisibility when an endpoint node flips, and to
    // cascade-delete incident edges when a node is removed.
    .index('by_source', ['sourceId'])
    .index('by_target', ['targetId']),

  vaults: defineTable({
    name: v.string(),
    ownerId: v.id('users'),
    /** Per-campaign faction identity colours, keyed by faction name (spec §4:
     *  faction colours are per-world and user-editable, not theme constants). */
    factionPalette: v.record(v.string(), v.string()),
  }).index('by_owner', ['ownerId']),

  members: defineTable({
    vaultId: v.id('vaults'),
    userId: v.id('users'),
    role: memberRole,
  })
    .index('by_vault_user', ['vaultId', 'userId'])
    .index('by_user', ['userId']),

  presence: defineTable({
    vaultId: v.id('vaults'),
    userId: v.id('users'),
    /** Which note this user is currently looking at, if any. */
    nodeId: v.optional(v.id('nodes')),
    /** Caret offset within that note's body, for live cursors (spec §2c). */
    cursor: v.optional(v.number()),
    lastSeen: v.number(),
  })
    .index('by_vault', ['vaultId'])
    .index('by_vault_user', ['vaultId', 'userId']),

  sessions: defineTable({
    vaultId: v.id('vaults'),
    title: v.string(),
    scheduledFor: v.optional(v.number()),
    /** The node currently "on screen" at the table. */
    sceneNodeId: v.optional(v.id('nodes')),
    notes: v.string(),
  }).index('by_vault', ['vaultId']),

  initiative: defineTable({
    sessionId: v.id('sessions'),
    /** Sort key for turn order. */
    order: v.number(),
    /** Links a combatant to a real character node, when one exists. */
    actorNodeId: v.optional(v.id('nodes')),
    name: v.string(),
    hpCurrent: v.optional(v.number()),
    hpMax: v.optional(v.number()),
    /** GM-only combatants (the ambush the players don't know about) are hidden
     *  from player reads exactly like nodes and edges are. */
    visibility,
  }).index('by_session', ['sessionId']),
});
