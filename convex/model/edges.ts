import type { GenericDatabaseWriter } from 'convex/server';
import type { DataModel, Doc, Id } from '../_generated/dataModel';
import type { Visibility } from '../lib/visibility';

/**
 * Edge visibility derivation (spec §2d).
 *
 * ---------------------------------------------------------------------------
 * WHY effectiveVisibility EXISTS — read before "simplifying" this away.
 * ---------------------------------------------------------------------------
 *
 * The naive rule is "filter edges where edge.visibility === 'shared'". That
 * leaks. Consider:
 *
 *     [Luka (shared)] --(shared: "is secretly")--> [The Cult (gm_only)]
 *
 * A player who receives that edge learns (a) a hidden node exists, (b) its
 * document Id, (c) its relation label, and (d) who it attaches to. That is the
 * entire secret minus the prose. So an edge is player-visible only when the
 * edge AND both endpoints are shared.
 *
 * That rule could be evaluated at read time, but it would mean loading both
 * endpoint documents for every edge in the vault on every graph read — an N+1
 * join, on the app's hottest query, which re-runs reactively for every
 * subscribed client on every edit. So we denormalize the answer onto the edge
 * document and index it. A player graph read becomes one range scan over
 * [vaultId, 'shared'].
 *
 * The cost of denormalizing is that it must be maintained. Two places do that,
 * and they are the ONLY places allowed to write `effectiveVisibility`:
 *   - insertEdge / patchEdge in lib/functions.ts (edge created or endpoints changed)
 *   - recomputeEdgesForNode, below (a node's visibility flipped)
 */

/**
 * An edge is visible to players only if all three of {edge, source node, target
 * node} are shared. Any gm_only among them makes the edge gm_only.
 */
export function computeEffectiveVisibility(
  edgeVis: Visibility,
  srcVis: Visibility,
  tgtVis: Visibility,
): Visibility {
  return edgeVis === 'gm_only' || srcVis === 'gm_only' || tgtVis === 'gm_only'
    ? 'gm_only'
    : 'shared';
}

/** Convenience overload for when you already hold the three documents. */
export function effectiveVisibilityFor(
  edge: Pick<Doc<'edges'>, 'visibility'>,
  src: Pick<Doc<'nodes'>, 'visibility'>,
  tgt: Pick<Doc<'nodes'>, 'visibility'>,
): Visibility {
  return computeEffectiveVisibility(edge.visibility, src.visibility, tgt.visibility);
}

/**
 * Reindex every edge incident to `nodeId` after that node's visibility changed.
 *
 * This powers the §7 "reveal to players" feature: when the GM flips a gm_only
 * node to shared mid-session, the node's whole subgraph must pop into the
 * players' view at once. Because players read edges through the
 * `by_vault_effvis` index, revealing the node is not enough — its edges are
 * still stamped gm_only until this runs.
 *
 * Runs inside the same mutation as the visibility flip, so the reveal is atomic:
 * there is no interleaving in which a subscribed player sees the node without
 * its edges (or, worse, before-and-after states that let them time the reveal).
 *
 * Cost is O(degree of node), which for a campaign graph is single digits.
 */
export async function recomputeEdgesForNode(
  db: GenericDatabaseWriter<DataModel>,
  nodeId: Id<'nodes'>,
): Promise<number> {
  const node = await db.get(nodeId);
  if (!node) return 0;

  const incident = [
    ...(await db
      .query('edges')
      .withIndex('by_source', (q) => q.eq('sourceId', nodeId))
      .collect()),
    ...(await db
      .query('edges')
      .withIndex('by_target', (q) => q.eq('targetId', nodeId))
      .collect()),
  ];

  // A self-loop appears in both index scans; dedupe so we don't double-patch.
  const seen = new Set<string>();
  let updated = 0;

  for (const edge of incident) {
    if (seen.has(edge._id)) continue;
    seen.add(edge._id);

    // The far endpoint. One of the two is `node` itself; reuse it rather than
    // re-fetching, and tolerate a dangling reference by failing CLOSED (a
    // missing endpoint is treated as gm_only, never as shared).
    const src = edge.sourceId === nodeId ? node : await db.get(edge.sourceId);
    const tgt = edge.targetId === nodeId ? node : await db.get(edge.targetId);

    const next: Visibility =
      src && tgt
        ? computeEffectiveVisibility(edge.visibility, src.visibility, tgt.visibility)
        : 'gm_only';

    if (next !== edge.effectiveVisibility) {
      await db.patch(edge._id, { effectiveVisibility: next });
      updated++;
    }
  }

  return updated;
}

/** All edges touching a node, deduped. Shared by delete-cascade and recompute. */
export async function incidentEdges(
  db: GenericDatabaseWriter<DataModel>,
  nodeId: Id<'nodes'>,
): Promise<Doc<'edges'>[]> {
  const both = [
    ...(await db
      .query('edges')
      .withIndex('by_source', (q) => q.eq('sourceId', nodeId))
      .collect()),
    ...(await db
      .query('edges')
      .withIndex('by_target', (q) => q.eq('targetId', nodeId))
      .collect()),
  ];
  const seen = new Set<string>();
  return both.filter((e) => (seen.has(e._id) ? false : (seen.add(e._id), true)));
}
