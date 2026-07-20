import { v, ConvexError } from 'convex/values';
import { customQuery, customMutation, customCtx } from 'convex-helpers/server/customFunctions';
import type { GenericDatabaseReader, GenericDatabaseWriter } from 'convex/server';
import { query, mutation } from '../_generated/server';
import type { DataModel, Doc, Id } from '../_generated/dataModel';
import { requireMembership, requireUser, type Membership } from './membership';
import {
  toPublicNode,
  toPublicEdge,
  type PublicNode,
  type PublicEdge,
  type Role,
  type Visibility,
} from './visibility';
import {
  computeEffectiveVisibility,
  recomputeEdgesForNode,
  incidentEdges,
} from '../model/edges';

/**
 * ===========================================================================
 * The function builders. Every ACHA function that touches vault data is built
 * with one of these — there are no exceptions and there should never be one.
 * ===========================================================================
 *
 * The design goal (spec §2d, §7): make forgetting the visibility filter a
 * COMPILE ERROR rather than a code-review miss. Three mechanisms, layered:
 *
 *  1. TYPE ERASURE. Inside a vault function, `ctx.db` is typed against a data
 *     model with `nodes` and `edges` REMOVED. `ctx.db.query('nodes')` does not
 *     typecheck. There is no unfiltered path to reach for.
 *
 *  2. A PRE-FILTERED ACCESSOR. `ctx.vaultDb` exposes the operations feature code
 *     actually needs — node(), nodes(), edges(), graph(), insertNode(), ... —
 *     each of which has the caller's role baked in at construction time and
 *     applies the filter internally. You cannot call these "wrong"; there is no
 *     parameter that turns the filter off.
 *
 *  3. DISTINCT WIRE TYPES. Accessors return PublicNode/PublicEdge, not
 *     Doc<'nodes'>/Doc<'edges'>. Content is already stripped. A function
 *     returning PublicNode[] cannot be handed a raw doc.
 *
 * If you find yourself needing raw `db` access to nodes/edges, you are writing
 * a `model/` helper, not a feature function — put it there, where it takes a
 * db handle explicitly and its callers are auditable.
 */

// ---------------------------------------------------------------------------
// 1. Type erasure
// ---------------------------------------------------------------------------

/** The data model minus the two security-sensitive tables. */
type SafeDataModel = Omit<DataModel, 'nodes' | 'edges'>;

/** `ctx.db` as seen by feature code: everything except nodes and edges. */
export type SafeDatabaseReader = GenericDatabaseReader<SafeDataModel>;
export type SafeDatabaseWriter = GenericDatabaseWriter<SafeDataModel>;

// ---------------------------------------------------------------------------
// 2a. VaultReader — every read is pre-filtered by role
// ---------------------------------------------------------------------------

export type NodeFilter = {
  folderPath?: string;
  type?: Doc<'nodes'>['type'];
};

export type Graph = { nodes: PublicNode[]; edges: PublicEdge[] };

export class VaultReader {
  constructor(
    protected readonly rawDb: GenericDatabaseReader<DataModel>,
    public readonly vaultId: Id<'vaults'>,
    /**
     * The role this reader enforces. For a player this is always 'player'. For
     * a GM it is 'gm', unless the GM explicitly asked to preview the player
     * view — see `effectiveRole()` below.
     */
    public readonly role: Role,
  ) {}

  /** Visibility values this reader may read. Players: exactly ['shared']. */
  private get allowed(): Visibility[] {
    return this.role === 'gm' ? ['gm_only', 'shared'] : ['shared'];
  }

  private visible(vis: Visibility): boolean {
    return this.role === 'gm' || vis === 'shared';
  }

  // -- nodes ---------------------------------------------------------------

  /**
   * One node by id. Returns null (not a throw, and not a distinguishable
   * "forbidden") when the node is gm_only and the caller is a player — a
   * player must not be able to probe for the existence of a secret node by
   * comparing error codes.
   *
   * Also returns null for a node in a different vault: an Id is a bearer token
   * and a member of vault A must not read vault B by pasting an id.
   */
  async node(id: Id<'nodes'>): Promise<PublicNode | null> {
    const doc = await this.rawDb.get(id);
    if (!doc) return null;
    if (doc.vaultId !== this.vaultId) return null;
    if (!this.visible(doc.visibility)) return null;
    return toPublicNode(doc, this.role);
  }

  /**
   * Nodes in this vault, optionally narrowed by folder or type.
   *
   * The player path is a range scan on [vaultId, 'shared'] — gm_only rows are
   * never loaded, so they cannot be leaked even by a downstream bug.
   */
  async nodes(filter: NodeFilter = {}): Promise<PublicNode[]> {
    const out: Doc<'nodes'>[] = [];

    if (filter.folderPath !== undefined) {
      // Folder-scoped: use by_vault_folder, then apply the visibility predicate
      // in memory. Still safe — the filter is applied here, unconditionally,
      // before anything is converted to a wire type.
      const rows = await this.rawDb
        .query('nodes')
        .withIndex('by_vault_folder', (q) =>
          q.eq('vaultId', this.vaultId).eq('folderPath', filter.folderPath!),
        )
        .collect();
      out.push(...rows.filter((n) => this.visible(n.visibility)));
    } else {
      // One indexed scan per allowed visibility (1 for players, 2 for GMs).
      for (const vis of this.allowed) {
        const rows = await this.rawDb
          .query('nodes')
          .withIndex('by_vault_visibility', (q) =>
            q.eq('vaultId', this.vaultId).eq('visibility', vis),
          )
          .collect();
        out.push(...rows);
      }
    }

    const typed = filter.type ? out.filter((n) => n.type === filter.type) : out;
    return typed.map((n) => toPublicNode(n, this.role));
  }

  /**
   * Batch fetch by id, silently dropping anything the caller may not see.
   * Length of the result is NOT guaranteed to match the input — callers must
   * not zip by index. (Preserving position would itself leak: a null hole tells
   * a player "there is a secret at index 3".)
   */
  async nodesByIds(ids: Id<'nodes'>[]): Promise<PublicNode[]> {
    const out: PublicNode[] = [];
    for (const id of ids) {
      const n = await this.node(id);
      if (n) out.push(n);
    }
    return out;
  }

  // -- edges ---------------------------------------------------------------

  /**
   * All edges in this vault the caller may see.
   *
   * Filters on `effectiveVisibility`, NOT `visibility`. See model/edges.ts for
   * why — filtering on `visibility` here would ship players edges pointing at
   * secret nodes.
   */
  async edges(): Promise<PublicEdge[]> {
    const out: Doc<'edges'>[] = [];
    for (const vis of this.allowed) {
      const rows = await this.rawDb
        .query('edges')
        .withIndex('by_vault_effvis', (q) =>
          q.eq('vaultId', this.vaultId).eq('effectiveVisibility', vis),
        )
        .collect();
      out.push(...rows);
    }
    return out.map(toPublicEdge);
  }

  /**
   * Edges incident to one node — the backlinks / neighborhood query.
   *
   * If the caller cannot see the node itself, they get nothing: asking about a
   * secret node must not be more informative than not asking.
   */
  async edgesFor(nodeId: Id<'nodes'>): Promise<PublicEdge[]> {
    const anchor = await this.node(nodeId);
    if (!anchor) return [];

    const both = [
      ...(await this.rawDb
        .query('edges')
        .withIndex('by_source', (q) => q.eq('sourceId', nodeId))
        .collect()),
      ...(await this.rawDb
        .query('edges')
        .withIndex('by_target', (q) => q.eq('targetId', nodeId))
        .collect()),
    ];

    const seen = new Set<string>();
    return both
      .filter((e) => e.vaultId === this.vaultId)
      .filter((e) => this.visible(e.effectiveVisibility))
      .filter((e) => (seen.has(e._id) ? false : (seen.add(e._id), true)))
      .map(toPublicEdge);
  }

  /**
   * The graph pane's payload (spec §5). Both halves are already filtered, and
   * because `effectiveVisibility` accounts for endpoints, the returned edge set
   * is guaranteed closed over the returned node set — no dangling edges, which
   * is both a rendering requirement and the anti-leak invariant.
   */
  async graph(): Promise<Graph> {
    const [nodes, edges] = await Promise.all([this.nodes(), this.edges()]);
    return { nodes, edges };
  }
}

// ---------------------------------------------------------------------------
// 2b. VaultWriter — reads as above, plus writes that maintain the invariants
// ---------------------------------------------------------------------------

export type InsertNodeArgs = {
  title: string;
  type: Doc<'nodes'>['type'];
  content?: string;
  folderPath?: string;
  tags?: string[];
  visibility?: Visibility;
  factionColor?: string;
  fields?: Record<string, string>;
};

export type InsertEdgeArgs = {
  sourceId: Id<'nodes'>;
  targetId: Id<'nodes'>;
  relationLabel: string;
  status?: Doc<'edges'>['status'];
  source?: Doc<'edges'>['source'];
  visibility?: Visibility;
  confidence?: number;
};

export class VaultWriter extends VaultReader {
  constructor(
    private readonly db: GenericDatabaseWriter<DataModel>,
    vaultId: Id<'vaults'>,
    role: Role,
  ) {
    super(db, vaultId, role);
  }

  /**
   * Guard for writes. A player may not create or modify gm_only content, and a
   * player may not write to a doc they cannot even read.
   */
  private assertCanWrite(vis: Visibility) {
    if (vis === 'gm_only' && this.role !== 'gm') {
      throw new ConvexError('forbidden:gm_required');
    }
  }

  /** Load a node for writing, enforcing vault scope + visibility. */
  private async rawNode(id: Id<'nodes'>): Promise<Doc<'nodes'>> {
    const doc = await this.db.get(id);
    // Same opacity as reads: "not found" and "not yours" are indistinguishable.
    if (!doc || doc.vaultId !== this.vaultId) throw new ConvexError('not_found');
    if (!(this.role === 'gm' || doc.visibility === 'shared')) {
      throw new ConvexError('not_found');
    }
    return doc;
  }

  async insertNode(args: InsertNodeArgs): Promise<PublicNode> {
    const visibility = args.visibility ?? 'shared';
    this.assertCanWrite(visibility);

    const now = Date.now();
    const id = await this.db.insert('nodes', {
      vaultId: this.vaultId,
      title: args.title,
      type: args.type,
      content: args.content ?? '',
      folderPath: args.folderPath ?? '/',
      tags: args.tags ?? [],
      visibility,
      factionColor: args.factionColor,
      fields: args.fields,
      createdAt: now,
      updatedAt: now,
    });

    const doc = await this.db.get(id);
    return toPublicNode(doc!, this.role);
  }

  /**
   * Patch a node. `visibility` is deliberately NOT patchable here — it must go
   * through setNodeVisibility() so the edge cascade cannot be bypassed. The
   * type excludes it, so attempting to is a compile error.
   */
  async patchNode(
    id: Id<'nodes'>,
    patch: Partial<Omit<InsertNodeArgs, 'visibility'>>,
  ): Promise<PublicNode> {
    await this.rawNode(id);
    await this.db.patch(id, { ...patch, updatedAt: Date.now() });
    const doc = await this.db.get(id);
    return toPublicNode(doc!, this.role);
  }

  /**
   * Flip a node's visibility — the "reveal to players" action (spec §7).
   *
   * GM-only: a player must not be able to reveal the GM's secrets, and (more
   * subtly) must not be able to HIDE canon from the rest of the table.
   *
   * Cascades to incident edges in the same transaction, so a revealed node and
   * its edges land in players' subscriptions together. Skipping the cascade
   * would leave the node visible but islanded — visibly wrong, and it would
   * silently strand the edges as permanently gm_only.
   */
  async setNodeVisibility(id: Id<'nodes'>, visibility: Visibility): Promise<PublicNode> {
    if (this.role !== 'gm') throw new ConvexError('forbidden:gm_required');

    await this.rawNode(id);
    await this.db.patch(id, { visibility, updatedAt: Date.now() });
    await recomputeEdgesForNode(this.db, id);

    const doc = await this.db.get(id);
    return toPublicNode(doc!, this.role);
  }

  async insertEdge(args: InsertEdgeArgs): Promise<PublicEdge> {
    const visibility = args.visibility ?? 'shared';
    this.assertCanWrite(visibility);

    // Endpoints must be readable by the caller and in this vault. This also
    // stops a player from creating an edge to a node they only guessed the id
    // of, which would otherwise confirm that node's existence.
    const src = await this.rawNode(args.sourceId);
    const tgt = await this.rawNode(args.targetId);

    const id = await this.db.insert('edges', {
      vaultId: this.vaultId,
      sourceId: args.sourceId,
      targetId: args.targetId,
      relationLabel: args.relationLabel,
      status: args.status ?? 'confirmed',
      source: args.source ?? 'manual',
      visibility,
      // Derived here, at the only moment all three inputs are in hand.
      effectiveVisibility: computeEffectiveVisibility(
        visibility,
        src.visibility,
        tgt.visibility,
      ),
      confidence: args.confidence,
      createdAt: Date.now(),
    });

    return toPublicEdge((await this.db.get(id))!);
  }

  /**
   * Patch an edge. Recomputes `effectiveVisibility` unconditionally afterwards
   * — cheaper than reasoning about which patches could invalidate it, and
   * "cheaper than reasoning about it" is the correct trade for this field.
   */
  async patchEdge(
    id: Id<'edges'>,
    patch: Partial<Pick<Doc<'edges'>, 'relationLabel' | 'status' | 'visibility' | 'confidence'>>,
  ): Promise<PublicEdge> {
    const edge = await this.db.get(id);
    if (!edge || edge.vaultId !== this.vaultId) throw new ConvexError('not_found');
    if (!(this.role === 'gm' || edge.effectiveVisibility === 'shared')) {
      throw new ConvexError('not_found');
    }
    if (patch.visibility) this.assertCanWrite(patch.visibility);

    await this.db.patch(id, patch);

    const after = (await this.db.get(id))!;
    const src = await this.db.get(after.sourceId);
    const tgt = await this.db.get(after.targetId);
    const eff = src && tgt
      ? computeEffectiveVisibility(after.visibility, src.visibility, tgt.visibility)
      : 'gm_only'; // fail closed on a dangling endpoint

    if (eff !== after.effectiveVisibility) {
      await this.db.patch(id, { effectiveVisibility: eff });
    }
    return toPublicEdge((await this.db.get(id))!);
  }

  /** Delete a node and every edge incident to it. Leaving orphan edges behind
   *  would both break the graph render and resurrect the dangling-edge leak. */
  async deleteNode(id: Id<'nodes'>): Promise<void> {
    await this.rawNode(id);
    for (const edge of await incidentEdges(this.db, id)) {
      await this.db.delete(edge._id);
    }
    await this.db.delete(id);
  }

  async deleteEdge(id: Id<'edges'>): Promise<void> {
    const edge = await this.db.get(id);
    if (!edge || edge.vaultId !== this.vaultId) throw new ConvexError('not_found');
    if (!(this.role === 'gm' || edge.effectiveVisibility === 'shared')) {
      throw new ConvexError('not_found');
    }
    await this.db.delete(id);
  }
}

// ---------------------------------------------------------------------------
// 3. Role resolution and the preview toggle
// ---------------------------------------------------------------------------

/**
 * The GM/Player view toggle (spec §2d).
 *
 * The toggle is PREVIEW ONLY and strictly one-directional: it lets a GM narrow
 * their own results down to what a player would see. It can never widen
 * anyone's results.
 *
 *   GM     + preview 'player'  -> 'player'   (the point of the feature)
 *   GM     + preview 'gm'/none -> 'gm'
 *   player + preview 'gm'      -> 'player'   (ignored — the attack this blocks)
 *   player + anything          -> 'player'
 *
 * `memberRole` comes from the members table. `preview` comes from the client
 * and is therefore untrusted input; note it only ever appears on the narrowing
 * side of this expression.
 */
export function effectiveRole(memberRole: Role, preview?: 'gm' | 'player'): Role {
  if (memberRole !== 'gm') return 'player';
  return preview === 'player' ? 'player' : 'gm';
}

/** Args every vault function accepts. */
const vaultArgs = {
  vaultId: v.id('vaults'),
  /** GM-only preview narrowing; ignored for players. See effectiveRole(). */
  preview: v.optional(v.union(v.literal('gm'), v.literal('player'))),
};

// ---------------------------------------------------------------------------
// 4. The builders
// ---------------------------------------------------------------------------

/**
 * A read function scoped to a vault the caller belongs to.
 *
 * Adds to ctx:
 *   ctx.vaultId    : Id<'vaults'>
 *   ctx.membership : Membership          (role from the DB, authoritative)
 *   ctx.role       : Role                (after preview narrowing)
 *   ctx.vaultDb    : VaultReader         (pre-filtered accessors)
 *   ctx.db         : SafeDatabaseReader  (nodes/edges ERASED from the type)
 *
 * Throws ConvexError('unauthenticated' | 'forbidden') before the handler runs.
 */
export const authedVaultQuery = customQuery(query, {
  args: vaultArgs,
  input: async (ctx, args) => {
    const membership = await requireMembership(ctx, args.vaultId);
    const role = effectiveRole(membership.role, args.preview);
    return {
      ctx: {
        vaultId: args.vaultId,
        membership,
        role,
        vaultDb: new VaultReader(ctx.db, args.vaultId, role),
        // Type erasure. The value is the same handle; the TYPE is what stops
        // feature code from reaching nodes/edges unfiltered.
        db: ctx.db as unknown as SafeDatabaseReader,
      },
      // vaultId/preview are consumed here; handlers declare their own args.
      args: {},
    };
  },
});

/**
 * A write function scoped to a vault the caller belongs to. Same ctx as
 * authedVaultQuery, but `ctx.vaultDb` is a VaultWriter and `ctx.db` is a
 * SafeDatabaseWriter.
 *
 * Note this does NOT require the GM role — players legitimately write shared
 * notes. Writes that must be GM-only are gated inside VaultWriter
 * (setNodeVisibility, gm_only content) or built with `gmOnlyMutation`.
 */
export const authedVaultMutation = customMutation(mutation, {
  args: vaultArgs,
  input: async (ctx, args) => {
    const membership = await requireMembership(ctx, args.vaultId);
    const role = effectiveRole(membership.role, args.preview);
    return {
      ctx: {
        vaultId: args.vaultId,
        membership,
        role,
        vaultDb: new VaultWriter(ctx.db, args.vaultId, role),
        db: ctx.db as unknown as SafeDatabaseWriter,
      },
      args: {},
    };
  },
});

/**
 * A write function that requires the GM role — explicit opt-in, never implicit.
 *
 * Use for: creating gm_only content, revealing nodes to players, editing the
 * faction palette, GM-only initiative combatants.
 *
 * Deliberately ignores `preview`: a GM previewing the player view is still a
 * GM, and their edits must not silently start failing (or worse, half-applying)
 * because a UI toggle was left flipped. Preview affects READS only.
 */
export const gmOnlyMutation = customMutation(mutation, {
  args: { vaultId: v.id('vaults') },
  input: async (ctx, args) => {
    const membership = await requireMembership(ctx, args.vaultId);
    if (membership.role !== 'gm') throw new ConvexError('forbidden:gm_required');
    return {
      ctx: {
        vaultId: args.vaultId,
        membership,
        role: 'gm' as Role,
        vaultDb: new VaultWriter(ctx.db, args.vaultId, 'gm'),
        db: ctx.db as unknown as SafeDatabaseWriter,
      },
      args: {},
    };
  },
});

/**
 * An authenticated function with no vault scope (vault creation, "my vaults").
 * Full `ctx.db` — these functions do not touch nodes or edges.
 */
export const authedQuery = customQuery(
  query,
  customCtx(async (ctx) => ({ userId: await requireUser(ctx as never) })),
);

export const authedMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ userId: await requireUser(ctx as never) })),
);

export type { Membership, PublicNode, PublicEdge, Role, Visibility };
