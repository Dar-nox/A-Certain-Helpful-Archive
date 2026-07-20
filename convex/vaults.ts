import { v, ConvexError } from 'convex/values';
import { authedQuery, authedMutation, gmOnlyMutation } from './lib/functions';

/**
 * Vault lifecycle and the per-campaign faction palette.
 *
 * These functions are built with `authedQuery`/`authedMutation` rather than the
 * vault-scoped builders, because they run either before a membership exists
 * (create) or across several vaults at once (listMine). They get a full
 * `ctx.db` — which is safe here only because none of them read `nodes` or
 * `edges`. If you ever need node data in this file, switch that function to a
 * vault-scoped builder rather than reaching into `ctx.db`.
 */

/**
 * Seed faction colours for a brand-new vault (spec §4).
 *
 * These live in the vault document, NOT in the theme CSS, because faction
 * identity colours are per-campaign and user-editable — the three below are
 * example seeds that a group is expected to replace with their own factions.
 * Baking them into the stylesheet would make every campaign in the world share
 * one set of factions.
 */
export const DEFAULT_FACTION_PALETTE: Record<string, string> = {
  Bellato: '#B8654F',
  Holycora: '#CDBB8C',
  Accretia: '#7089A0',
};

/**
 * Create a vault. The creator becomes its owner and is enrolled as the GM —
 * a vault with no GM would have no one able to create secrets or reveal them,
 * so the membership row is written in the same transaction as the vault.
 */
export const create = authedMutation({
  args: {
    name: v.string(),
    factionPalette: v.optional(v.record(v.string(), v.string())),
  },
  handler: async (ctx, args) => {
    const vaultId = await ctx.db.insert('vaults', {
      name: args.name,
      ownerId: ctx.userId,
      factionPalette: args.factionPalette ?? DEFAULT_FACTION_PALETTE,
    });

    await ctx.db.insert('members', {
      vaultId,
      userId: ctx.userId,
      role: 'gm',
    });

    return vaultId;
  },
});

/** Every vault the caller is a member of, with their role in each. */
export const listMine = authedQuery({
  args: {},
  handler: async (ctx) => {
    const memberships = await ctx.db
      .query('members')
      .withIndex('by_user', (q) => q.eq('userId', ctx.userId))
      .collect();

    const vaults = [];
    for (const m of memberships) {
      const vault = await ctx.db.get(m.vaultId);
      // A membership can outlive its vault if a delete raced; skip rather than
      // returning a null-shaped row the client has to defend against.
      if (vault) vaults.push({ ...vault, role: m.role });
    }
    return vaults;
  },
});

/** A single vault's metadata, if the caller belongs to it. */
export const get = authedQuery({
  args: { vaultId: v.id('vaults') },
  handler: async (ctx, args) => {
    const member = await ctx.db
      .query('members')
      .withIndex('by_vault_user', (q) =>
        q.eq('vaultId', args.vaultId).eq('userId', ctx.userId),
      )
      .unique();
    if (!member) throw new ConvexError('forbidden');

    const vault = await ctx.db.get(args.vaultId);
    if (!vault) throw new ConvexError('forbidden');
    return { ...vault, role: member.role };
  },
});

/**
 * Edit the faction palette. GM-only: faction colours are a world-authoring
 * decision, and letting a player recolour factions would let them scramble the
 * graph's identity axis (spec §4) for everyone at the table.
 *
 * Replaces the palette wholesale rather than merging, so removing a faction is
 * expressible. The client sends the full map it wants to end up with.
 */
export const setFactionPalette = gmOnlyMutation({
  args: { factionPalette: v.record(v.string(), v.string()) },
  handler: async (ctx, args) => {
    await ctx.db.patch(ctx.vaultId, { factionPalette: args.factionPalette });
    return null;
  },
});

/**
 * Add a member to the vault. GM-only — a player must not be able to invite
 * themselves to a higher role or add outsiders to a private campaign.
 */
export const addMember = gmOnlyMutation({
  args: {
    userId: v.id('users'),
    role: v.union(v.literal('gm'), v.literal('player')),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('members')
      .withIndex('by_vault_user', (q) =>
        q.eq('vaultId', ctx.vaultId).eq('userId', args.userId),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { role: args.role });
      return existing._id;
    }

    return ctx.db.insert('members', {
      vaultId: ctx.vaultId,
      userId: args.userId,
      role: args.role,
    });
  },
});
