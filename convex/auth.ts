import { convexAuth } from '@convex-dev/auth/server';
import { Password } from '@convex-dev/auth/providers/Password';

/**
 * Convex Auth (spec §7, "auth with vault membership + roles").
 *
 * Password is the simplest provider that works with zero external setup, which
 * is what a scaffold wants. Swapping in OAuth later is additive — add providers
 * to this array; nothing downstream changes, because everything downstream
 * depends on `getAuthUserId()` returning an `Id<'users'>`, not on how the user
 * proved who they are.
 *
 * IMPORTANT: authentication only establishes WHO the caller is. It says nothing
 * about what they may read. Authorization — vault membership, the gm/player
 * role, and the §2d visibility rule — lives entirely in `lib/membership.ts` and
 * `lib/functions.ts`. Do not add access checks here.
 */
export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [Password],
});
