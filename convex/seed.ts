import type { GenericDatabaseWriter } from 'convex/server';
import { internalMutation, mutation } from './_generated/server';
import type { DataModel, Id } from './_generated/dataModel';
import { computeEffectiveVisibility } from './model/edges';
import { requireUser } from './lib/membership';
import { DEFAULT_FACTION_PALETTE } from './vaults';

/** Names the seeded vault, and doubles as the idempotency key for
 *  `seedDemoForMe` below. */
export const DEMO_VAULT_NAME = 'Demo Campaign';

/**
 * Demo vault seed — mirrors the 6 nodes / 6 edges in `acha-ui-mockup.html` so
 * the real app boots into the same picture as the visual reference.
 *
 * ---------------------------------------------------------------------------
 * Why this file writes through raw `db` instead of VaultWriter.
 * ---------------------------------------------------------------------------
 * VaultWriter requires a caller identity and a members row to derive a role
 * from. A seed has neither — it runs as `internalMutation`, reachable only from
 * the CLI or another Convex function, never from a browser. Bypassing the
 * builders is therefore correct here rather than a shortcut.
 *
 * The obligation that comes with bypassing them: this file is now responsible
 * for maintaining `effectiveVisibility` by hand. It does, via
 * `computeEffectiveVisibility` below — the same function VaultWriter uses. Do
 * not open-code the rule.
 */

/**
 * Seeded deliberately so the visibility tests have something real to catch:
 *
 *   - `Vos` is gm_only — a rival whose existence the players don't know yet.
 *   - The `Luka --suspects--> Vos` edge is `visibility: 'shared'`, yet must
 *     still be invisible to players because its target is secret. That edge is
 *     the exact case a naive `edge.visibility === 'shared'` filter leaks, and
 *     the reason `effectiveVisibility` exists.
 *   - `Luka`'s body contains a `:::gm` block, so the content-stripping path is
 *     exercised on a node players CAN otherwise see.
 */
export async function seedDemoVault(
  db: GenericDatabaseWriter<DataModel>,
  options: {
    /**
     * Use this existing user as the vault's GM/owner instead of minting a
     * synthetic one. This is what makes the demo world reachable from a real
     * signed-in account: without it the vault is owned by `gm@acha.local`, whom
     * nobody can log in as, so a real user is not a member and sees nothing.
     */
    gmUserId?: Id<'users'>;
  } = {},
): Promise<{
  vaultId: Id<'vaults'>;
  gmUserId: Id<'users'>;
  playerUserId: Id<'users'>;
  nodeIds: Record<string, Id<'nodes'>>;
}> {
  // -- users & vault -------------------------------------------------------

  const gmUserId =
    options.gmUserId ??
    (await db.insert('users', {
      name: 'Demo GM',
      email: 'gm@acha.local',
    }));
  const playerUserId = await db.insert('users', {
    name: 'Demo Player',
    email: 'player@acha.local',
  });

  const vaultId = await db.insert('vaults', {
    name: DEMO_VAULT_NAME,
    ownerId: gmUserId,
    // Faction identity colours live on the VAULT (spec §4) — they are
    // per-campaign and user-editable, not theme constants. #B8654F / #CDBB8C /
    // #7089A0 are example seeds, expected to be replaced per world.
    factionPalette: DEFAULT_FACTION_PALETTE,
  });

  // Both roles exist so the visibility tests can query as each.
  await db.insert('members', { vaultId, userId: gmUserId, role: 'gm' });
  await db.insert('members', { vaultId, userId: playerUserId, role: 'player' });

  // -- nodes (the mockup's six) -------------------------------------------

  const now = Date.now();
  const node = async (
    key: string,
    fields: {
      title: string;
      type: 'character' | 'faction' | 'location' | 'item' | 'event' | 'session' | 'custom';
      content: string;
      folderPath: string;
      visibility: 'gm_only' | 'shared';
      tags?: string[];
      factionColor?: string;
    },
  ) => [key, await db.insert('nodes', {
    vaultId,
    tags: [],
    createdAt: now,
    updatedAt: now,
    ...fields,
  })] as const;

  const nodeIds = Object.fromEntries(
    await Promise.all([
      node('luka', {
        title: 'Luka',
        type: 'character',
        folderPath: '/Characters',
        visibility: 'shared',
        tags: ['pc', 'bellato'],
        // Faction allegiance accent ring (spec §4).
        factionColor: DEFAULT_FACTION_PALETTE.Bellato,
        content: [
          'Luka trains at the Academy and answers to Bellato.',
          '',
          ':::gm',
          'Luka already suspects Vos is watching them, but has told no one.',
          ':::',
          '',
          'Carries a worn token they refuse to explain.',
        ].join('\n'),
      }),
      node('ilay', {
        title: 'Ilay',
        type: 'character',
        folderPath: '/Characters',
        visibility: 'shared',
        tags: ['pc'],
        content: "Luka's closest ally at the Academy.",
      }),
      node('bell', {
        title: 'Bellato',
        type: 'faction',
        folderPath: '/Factions',
        visibility: 'shared',
        tags: ['faction'],
        // Faction nodes are filled with their own identity colour, not a
        // generic type colour (spec §4, axis 1).
        factionColor: DEFAULT_FACTION_PALETTE.Bellato,
        content: 'A martial order that rules over the Academy district.',
      }),
      node('acad', {
        title: 'Academy',
        type: 'location',
        folderPath: '/Locations',
        visibility: 'shared',
        tags: ['location'],
        content: 'Where the duelists train. Bellato holds the charter.',
      }),
      node('vos', {
        title: 'Vos',
        type: 'character',
        folderPath: '/Characters',
        // THE SECRET. Players must not see this node, nor infer it.
        visibility: 'gm_only',
        tags: ['npc', 'antagonist'],
        content: 'Shadowing Luka on behalf of a third party. Not yet revealed.',
      }),
      node('token', {
        title: 'token',
        type: 'item',
        folderPath: '/Items',
        visibility: 'shared',
        tags: ['item'],
        content: 'A worn metal token. Origin unclear.',
      }),
    ]),
  ) as Record<string, Id<'nodes'>>;

  // -- edges (the mockup's six) -------------------------------------------

  const vis = async (id: Id<'nodes'>) => (await db.get(id))!.visibility;

  const edge = async (
    sourceKey: string,
    targetKey: string,
    relationLabel: string,
    status: 'proposed' | 'confirmed' | 'rejected',
    source: 'ai' | 'manual',
    visibility: 'gm_only' | 'shared',
    confidence?: number,
  ) => {
    const sourceId = nodeIds[sourceKey];
    const targetId = nodeIds[targetKey];
    return db.insert('edges', {
      vaultId,
      sourceId,
      targetId,
      relationLabel,
      status,
      source,
      visibility,
      // Derived, never hand-written — same rule as the runtime write path.
      effectiveVisibility: computeEffectiveVisibility(
        visibility,
        await vis(sourceId),
        await vis(targetId),
      ),
      confidence,
      createdAt: now,
    });
  };

  await edge('luka', 'ilay', 'ally_of', 'confirmed', 'manual', 'shared');
  await edge('luka', 'bell', 'member_of', 'confirmed', 'manual', 'shared');
  await edge('luka', 'acad', 'trains_at', 'confirmed', 'manual', 'shared');
  // >>> The leak-test target. Marked `shared`, but points at gm_only Vos, so
  // >>> its effectiveVisibility resolves to 'gm_only' and players never see it.
  await edge('luka', 'vos', 'rival_of', 'proposed', 'ai', 'shared', 0.62);
  await edge('luka', 'token', 'carries', 'proposed', 'ai', 'shared', 0.41);
  await edge('bell', 'acad', 'rules_over', 'confirmed', 'manual', 'shared');

  return { vaultId, gmUserId, playerUserId, nodeIds };
}

/**
 * CLI entry point: `npx convex run seed:seedDemo`.
 *
 * `internalMutation`, not `mutation` — a seed that wipes and rewrites a vault
 * must not be callable from a browser.
 */
export const seedDemo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const { vaultId } = await seedDemoVault(ctx.db);
    return vaultId;
  },
});

/**
 * Browser entry point: seed the demo world and make ME its GM.
 *
 * A public `mutation`, unlike `seedDemo` above, because it needs an
 * authenticated caller to enrol — `npx convex run` has no identity, so this
 * could not be `internalMutation` and still do its job.
 *
 * Idempotent by owner: calling it twice returns the vault you already have
 * rather than seeding a second copy. That matters both for the obvious
 * double-click and because this is publicly callable — without the guard, a
 * signed-in user could seed unbounded vaults.
 */
export const seedDemoForMe = mutation({
  args: {},
  handler: async (ctx): Promise<Id<'vaults'>> => {
    const userId = await requireUser(ctx);

    const existing = await ctx.db
      .query('vaults')
      .withIndex('by_owner', (q) => q.eq('ownerId', userId))
      .filter((q) => q.eq(q.field('name'), DEMO_VAULT_NAME))
      .first();
    if (existing) return existing._id;

    const { vaultId } = await seedDemoVault(ctx.db, { gmUserId: userId });
    return vaultId;
  },
});
