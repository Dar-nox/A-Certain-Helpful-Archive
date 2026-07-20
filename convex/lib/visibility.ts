import type { Doc } from '../_generated/dataModel';

/**
 * Pure visibility logic (spec §2d). No database access, no ctx — everything in
 * here is a total function so it can be unit-tested in isolation and reasoned
 * about without a Convex runtime.
 */

export type Visibility = 'gm_only' | 'shared';
export type Role = 'gm' | 'player';

/** Is `who` allowed to see a document with this visibility? */
export function canSee(role: Role, vis: Visibility): boolean {
  return role === 'gm' || vis === 'shared';
}

/**
 * Which visibilities a role may read. Players get exactly one value, which is
 * why the read path can be a single indexed range scan on
 * [vaultId, 'shared'] instead of a full-table scan plus a filter.
 */
export function readableVisibilities(role: Role): Visibility[] {
  return role === 'gm' ? ['gm_only', 'shared'] : ['shared'];
}

// ---------------------------------------------------------------------------
// Field-level secrets (spec §2d, "field-level secrets within a shared note")
// ---------------------------------------------------------------------------
//
// The spec offers two options — marked inline blocks stripped server-side, or
// separate linked gm_only nodes — and says to pick ONE and be consistent. We
// pick inline marked blocks:
//
//     Ilay is the academy's top duelist.
//     :::gm
//     He is secretly Vos's younger brother.
//     :::
//     He trains every morning at dawn.
//
// Rationale: an NPC's true motive belongs in the flow of that NPC's note, and
// forcing every secret into its own node would litter the graph with orphan
// nodes whose mere existence is itself a tell.
//
// The stripping is SERVER-SIDE and unconditional for players. There is no code
// path that sends an unstripped body to a player, because the only type that
// crosses the wire is PublicNode, and the only way to build one is toPublicNode().

/** Matches a `:::gm` fenced block through its closing `:::`, including the
 *  trailing newline so stripping doesn't leave a blank gap. `[\s\S]` rather
 *  than the `s` flag to stay friendly to older TS lib targets. */
const GM_BLOCK = /^[ \t]*:::gm\b[\s\S]*?^[ \t]*:::[ \t]*$\n?/gm;

/** Does this body contain at least one GM-only block? */
export function hasGmBlocks(content: string): boolean {
  // Regexes with /g carry lastIndex state; test on a fresh instance.
  return new RegExp(GM_BLOCK.source, GM_BLOCK.flags).test(content);
}

/**
 * Remove every `:::gm ... :::` section from a markdown body.
 *
 * An unterminated `:::gm` (the GM is mid-typing) will NOT match the regex, so
 * we fail closed: if an opening marker exists with no matching close, truncate
 * from the opener. Failing open here would stream a half-typed secret to the
 * table.
 */
export function stripGmBlocks(content: string): string {
  const stripped = content.replace(new RegExp(GM_BLOCK.source, GM_BLOCK.flags), '');
  const dangling = /^[ \t]*:::gm\b/m.exec(stripped);
  return dangling ? stripped.slice(0, dangling.index) : stripped;
}

// ---------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------
//
// PublicNode / PublicEdge are structurally distinct from Doc<'nodes'> /
// Doc<'edges'>. That distinctness is the point: a function that returns
// Promise<PublicNode[]> cannot accidentally return raw docs, so "did this query
// sanitize its output?" is answered by the type checker instead of by review.

export type PublicNode = Omit<Doc<'nodes'>, 'content'> & {
  /** GM-only blocks already removed for player readers. */
  content: string;
  /** True when the original body had GM blocks. For a player this renders as a
   *  neutral "the GM has notes here" affordance; the CONTENT never ships. */
  hasHiddenBlocks: boolean;
};

export type PublicEdge = Doc<'edges'>;

/**
 * The one sanctioned way to turn a node document into something a client may
 * receive. GMs get the body verbatim; players get it stripped.
 *
 * Callers must have already established that `role` may see `doc` at all —
 * this function sanitizes fields, it does not authorize the read. The
 * VaultReader in `lib/functions.ts` handles authorization, and it is the only
 * thing that calls this.
 */
export function toPublicNode(doc: Doc<'nodes'>, role: Role): PublicNode {
  const hidden = hasGmBlocks(doc.content);
  return {
    ...doc,
    content: role === 'gm' ? doc.content : stripGmBlocks(doc.content),
    hasHiddenBlocks: hidden,
  };
}

export function toPublicEdge(doc: Doc<'edges'>): PublicEdge {
  // Edges carry no free-text body, so there is nothing to strip — but they still
  // go through a named converter so the wire type stays symmetric with nodes and
  // there is an obvious place to sanitize if edges ever gain a notes field.
  return doc;
}
