import { v } from 'convex/values';
import { authedVaultQuery, authedVaultMutation } from './lib/functions';

/**
 * Live presence (spec §2c): who is in the vault, what note they're on, where
 * their cursor is.
 */

/** Entries older than this are treated as gone. ~3 missed heartbeats. */
export const STALE_AFTER_MS = 30_000;

/**
 * Heartbeat. Clients call this on an interval and whenever the active note or
 * cursor changes; the row is upserted so a vault holds at most one presence
 * document per user.
 *
 * We do NOT validate that the caller can see `nodeId` here. Writing your own
 * location is always legal, and a player physically cannot navigate to a
 * gm_only node anyway — `nodes.get` returned them null. The interesting check
 * is on the read side, below.
 */
export const heartbeat = authedVaultMutation({
  args: {
    nodeId: v.optional(v.id('nodes')),
    cursor: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('presence')
      .withIndex('by_vault_user', (q) =>
        q.eq('vaultId', ctx.vaultId).eq('userId', ctx.membership.userId),
      )
      .unique();

    const row = {
      vaultId: ctx.vaultId,
      userId: ctx.membership.userId,
      nodeId: args.nodeId,
      cursor: args.cursor,
      lastSeen: Date.now(),
    };

    if (existing) {
      await ctx.db.patch(existing._id, row);
      return existing._id;
    }
    return ctx.db.insert('presence', row);
  },
});

/**
 * Who's here right now.
 *
 * ---------------------------------------------------------------------------
 * The non-obvious leak this guards against.
 * ---------------------------------------------------------------------------
 * Presence rows carry `nodeId` — the note that user is currently reading. When
 * the GM opens a gm_only node, a naive presence query would broadcast that
 * node's Id to every player at the table. They'd learn a secret node exists,
 * get its Id, and could watch the GM move between secrets in real time. The
 * `nodes` table stayed sealed and the secret still walked out through a
 * different door.
 *
 * So we resolve each `nodeId` through `ctx.vaultDb.node()` — which returns null
 * for anything the caller may not see — and blank the field when it doesn't
 * resolve. Players see "the GM is here, somewhere", which is the honest amount
 * of information. `cursor` is blanked along with it, since a caret offset into
 * an unnamed document is both useless and still a little bit of a tell.
 *
 * The general lesson: any table holding an `Id<'nodes'>` is a potential
 * visibility leak, even when the node table itself is filtered correctly.
 * `sessions.sceneNodeId` and `initiative.actorNodeId` need the same treatment
 * when those views get built.
 */
export const list = authedVaultQuery({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - STALE_AFTER_MS;

    const rows = await ctx.db
      .query('presence')
      .withIndex('by_vault', (q) => q.eq('vaultId', ctx.vaultId))
      .collect();

    const fresh = rows.filter((r) => r.lastSeen >= cutoff);

    return Promise.all(
      fresh.map(async (r) => {
        const visibleNode = r.nodeId ? await ctx.vaultDb.node(r.nodeId) : null;
        return {
          userId: r.userId,
          lastSeen: r.lastSeen,
          // Blanked when the viewer can't see where this user actually is.
          nodeId: visibleNode ? r.nodeId : undefined,
          cursor: visibleNode ? r.cursor : undefined,
        };
      }),
    );
  },
});
