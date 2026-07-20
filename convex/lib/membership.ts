import { ConvexError } from 'convex/values';
import { getAuthUserId } from '@convex-dev/auth/server';
import type { GenericDatabaseReader } from 'convex/server';
import type { DataModel, Doc, Id } from '../_generated/dataModel';
import type { Role } from './visibility';

export type Membership = {
  userId: Id<'users'>;
  vaultId: Id<'vaults'>;
  /**
   * The role as recorded in the `members` table. This is the ONLY source of
   * truth for a caller's role. It is never read from function args, never from
   * a header, never from a client toggle (spec §2d).
   */
  role: Role;
  member: Doc<'members'>;
};

/** Minimal ctx shape both queries and mutations satisfy. */
type MembershipCtx = {
  db: GenericDatabaseReader<DataModel>;
  auth: { getUserIdentity: () => Promise<unknown> };
};

/**
 * Resolve the calling identity to a vault membership, or throw.
 *
 * Throws ConvexError with a stable string code so the client can branch on it
 * without string-matching a prose message:
 *   'unauthenticated' — no signed-in user
 *   'forbidden'       — signed in, but not a member of this vault
 *
 * Note we do NOT distinguish "vault does not exist" from "you are not a member".
 * Both are 'forbidden'. Leaking vault existence to non-members is a small
 * enumeration oracle we have no reason to hand out.
 */
export async function requireMembership(
  ctx: MembershipCtx,
  vaultId: Id<'vaults'>,
): Promise<Membership> {
  const userId = await getAuthUserId(ctx as never);
  if (!userId) throw new ConvexError('unauthenticated');

  const member = await ctx.db
    .query('members')
    .withIndex('by_vault_user', (q) => q.eq('vaultId', vaultId).eq('userId', userId))
    .unique();

  if (!member) throw new ConvexError('forbidden');

  return { userId, vaultId, role: member.role, member };
}

/** Same, but additionally requires the GM role. Used by `gmOnlyMutation`. */
export async function requireGm(
  ctx: MembershipCtx,
  vaultId: Id<'vaults'>,
): Promise<Membership> {
  const m = await requireMembership(ctx, vaultId);
  if (m.role !== 'gm') throw new ConvexError('forbidden:gm_required');
  return m;
}

/** The signed-in user, or throw. For functions with no vault scope (e.g. vault
 *  creation, listMine). */
export async function requireUser(ctx: MembershipCtx): Promise<Id<'users'>> {
  const userId = await getAuthUserId(ctx as never);
  if (!userId) throw new ConvexError('unauthenticated');
  return userId;
}
