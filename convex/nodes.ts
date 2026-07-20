import { v } from 'convex/values';
import { authedVaultQuery, authedVaultMutation, gmOnlyMutation } from './lib/functions';
import { nodeType, visibility } from './schema';

/**
 * Node CRUD.
 *
 * Note what is NOT in this file: any mention of `visibility` filtering, any
 * call to `ctx.db.query('nodes')`, any content stripping. All of it happens
 * inside `ctx.vaultDb`. That absence is the design working — feature code
 * physically cannot express the unfiltered version (`ctx.db` has `nodes`
 * erased from its type), so there is no filter here to forget.
 */

/** All nodes in the vault the caller may see, optionally narrowed. */
export const list = authedVaultQuery({
  args: {
    folderPath: v.optional(v.string()),
    type: v.optional(nodeType),
  },
  handler: async (ctx, args) =>
    ctx.vaultDb.nodes({ folderPath: args.folderPath, type: args.type }),
});

/**
 * One node by id. Returns null for a node the caller may not see — the same
 * answer as for a node that does not exist, so the error can't be used to
 * probe for secrets.
 */
export const get = authedVaultQuery({
  args: { nodeId: v.id('nodes') },
  handler: async (ctx, args) => ctx.vaultDb.node(args.nodeId),
});

/** Backlinks / neighborhood: the node plus every edge touching it. */
export const withEdges = authedVaultQuery({
  args: { nodeId: v.id('nodes') },
  handler: async (ctx, args) => {
    const node = await ctx.vaultDb.node(args.nodeId);
    if (!node) return null;
    return { node, edges: await ctx.vaultDb.edgesFor(args.nodeId) };
  },
});

/**
 * Create a node. Players may create `shared` notes; passing
 * `visibility: 'gm_only'` as a player throws 'forbidden:gm_required' from
 * VaultWriter.insertNode.
 */
export const create = authedVaultMutation({
  args: {
    title: v.string(),
    type: nodeType,
    content: v.optional(v.string()),
    folderPath: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    visibility: v.optional(visibility),
    factionColor: v.optional(v.string()),
    fields: v.optional(v.record(v.string(), v.string())),
  },
  handler: async (ctx, args) => ctx.vaultDb.insertNode(args),
});

/**
 * Update a node's contents. `visibility` is intentionally absent from these
 * args — changing it must cascade to incident edges, so it goes through
 * `setVisibility` below. VaultWriter.patchNode's type excludes it too, making
 * the omission a compile-time guarantee rather than a convention.
 */
export const update = authedVaultMutation({
  args: {
    nodeId: v.id('nodes'),
    title: v.optional(v.string()),
    type: v.optional(nodeType),
    content: v.optional(v.string()),
    folderPath: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    factionColor: v.optional(v.string()),
    fields: v.optional(v.record(v.string(), v.string())),
  },
  handler: async (ctx, { nodeId, ...patch }) => ctx.vaultDb.patchNode(nodeId, patch),
});

/**
 * "Reveal to players" (spec §7) — and its inverse.
 *
 * GM-only by construction: built with `gmOnlyMutation`, so the role check
 * happens before the handler body exists. Flipping to 'shared' cascades the
 * node's edges in the same transaction, so the node and its subgraph appear in
 * players' live subscriptions together rather than in two visible steps.
 */
export const setVisibility = gmOnlyMutation({
  args: { nodeId: v.id('nodes'), visibility },
  handler: async (ctx, args) => ctx.vaultDb.setNodeVisibility(args.nodeId, args.visibility),
});

/** Delete a node and cascade-delete its incident edges. */
export const remove = authedVaultMutation({
  args: { nodeId: v.id('nodes') },
  handler: async (ctx, args) => {
    await ctx.vaultDb.deleteNode(args.nodeId);
    return null;
  },
});
