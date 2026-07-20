import { authedVaultQuery } from './lib/functions';

/**
 * The graph pane's payload (spec §5).
 *
 * This is the app's hottest query: it re-runs reactively for every subscribed
 * client on every vault edit, and it is the query most likely to leak, because
 * it returns the entire vault at once.
 *
 * Two properties make it safe and fast, both inherited from `ctx.vaultDb`:
 *
 *  - Cost: one indexed range scan for nodes and one for edges (per allowed
 *    visibility — so one each for a player, two each for a GM). No per-edge
 *    endpoint lookups, because `effectiveVisibility` was precomputed at write
 *    time.
 *
 *  - Safety: the returned edge set is closed over the returned node set. An
 *    edge is only 'shared' in `effectiveVisibility` when both its endpoints are
 *    shared, so a player can never receive an edge pointing at a node absent
 *    from their `nodes` array. That matters twice over — a dangling edge would
 *    both crash the d3-force link resolution and tell the player exactly where
 *    a secret is hiding.
 *
 * A GM previewing the player view (`preview: 'player'`) gets the identical
 * narrowed payload, so the toggle is a true preview rather than a CSS trick.
 */
export const getGraph = authedVaultQuery({
  args: {},
  handler: async (ctx) => ctx.vaultDb.graph(),
});
