import { v } from 'convex/values';
import { authedVaultQuery, authedVaultMutation } from './lib/functions';
import { edgeStatus, edgeSource, visibility } from './schema';

/**
 * Edge CRUD and the diff-review status transitions (spec §6).
 *
 * Every read here goes through `ctx.vaultDb`, which filters on
 * `effectiveVisibility` — the derived field that accounts for both endpoint
 * nodes, not just the edge's own `visibility`. See `model/edges.ts` for why
 * that distinction is the whole ballgame.
 */

/** Every edge in the vault the caller may see. */
export const list = authedVaultQuery({
  args: {},
  handler: async (ctx) => ctx.vaultDb.edges(),
});

/** Edges incident to one node. Empty if the caller can't see that node. */
export const listFor = authedVaultQuery({
  args: { nodeId: v.id('nodes') },
  handler: async (ctx, args) => ctx.vaultDb.edgesFor(args.nodeId),
});

/**
 * Create an edge.
 *
 * Defaults to `status: 'confirmed'`, `source: 'manual'` — a human drawing a
 * relationship in the UI is asserting canon directly. The AI path passes
 * `status: 'proposed', source: 'ai'` explicitly, per the §2b hard rule that
 * nothing the AI proposes enters canon without a human accept.
 *
 * `effectiveVisibility` is computed inside insertEdge from the edge plus both
 * endpoints; it is never accepted from the client.
 */
export const create = authedVaultMutation({
  args: {
    sourceId: v.id('nodes'),
    targetId: v.id('nodes'),
    relationLabel: v.string(),
    status: v.optional(edgeStatus),
    source: v.optional(edgeSource),
    visibility: v.optional(visibility),
    confidence: v.optional(v.number()),
  },
  handler: async (ctx, args) => ctx.vaultDb.insertEdge(args),
});

/**
 * The diff panel's accept/reject (spec §7): proposed -> confirmed | rejected.
 *
 * Rejected edges are kept rather than deleted so the UI can fade them out and
 * so a re-run of the same AI analysis can recognize an already-declined
 * suggestion instead of proposing it again.
 */
export const updateStatus = authedVaultMutation({
  args: { edgeId: v.id('edges'), status: edgeStatus },
  handler: async (ctx, args) => ctx.vaultDb.patchEdge(args.edgeId, { status: args.status }),
});

/** Relabel an edge or change its visibility. Recomputes effectiveVisibility. */
export const update = authedVaultMutation({
  args: {
    edgeId: v.id('edges'),
    relationLabel: v.optional(v.string()),
    visibility: v.optional(visibility),
    confidence: v.optional(v.number()),
  },
  handler: async (ctx, { edgeId, ...patch }) => ctx.vaultDb.patchEdge(edgeId, patch),
});

export const remove = authedVaultMutation({
  args: { edgeId: v.id('edges') },
  handler: async (ctx, args) => {
    await ctx.vaultDb.deleteEdge(args.edgeId);
    return null;
  },
});
