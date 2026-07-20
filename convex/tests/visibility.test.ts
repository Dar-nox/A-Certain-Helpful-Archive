import { describe, test, expect, beforeEach } from 'vitest';
import { convexTest } from 'convex-test';
import schema from '../schema';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { seedDemoVault } from '../seed';
import { computeEffectiveVisibility } from '../model/edges';
import { stripGmBlocks, hasGmBlocks } from '../lib/visibility';

/**
 * ===========================================================================
 * The GM/player visibility tests (spec §2d).
 * ===========================================================================
 *
 * These are the most important tests in the repo. Spec §2d calls server-enforced
 * visibility "the #1 thing to get right and to test", and the failure mode is
 * silent: a leak doesn't crash anything, it just quietly ships a GM's secret to
 * the table over the wire, where a player can read it out of the network payload
 * whatever the React UI chooses to render.
 *
 * So these assert on QUERY RESULTS — the actual bytes a player's session
 * receives — not on internal helper return values. A test that only checked
 * `canSee()` would pass while the leak sailed past it in a query that forgot to
 * call it.
 */

// convex-test needs the module graph explicitly when the test file doesn't sit
// at the convex/ root. `!(*.*.*)` excludes .test.ts / .d.ts from the glob.
const modules = import.meta.glob('../**/!(*.*.*)*.*s');

type Ctx = {
  t: ReturnType<typeof convexTest>;
  vaultId: Id<'vaults'>;
  gmUserId: Id<'users'>;
  playerUserId: Id<'users'>;
  nodeIds: Record<string, Id<'nodes'>>;
};

let ctx: Ctx;

beforeEach(async () => {
  const t = convexTest(schema, modules);
  const seeded = await t.run(async (c) => seedDemoVault(c.db));
  ctx = { t, ...seeded };
});

/** A client session authenticated as the seeded GM. */
const asGm = () => ctx.t.withIdentity({ subject: ctx.gmUserId });
/** A client session authenticated as the seeded player. */
const asPlayer = () => ctx.t.withIdentity({ subject: ctx.playerUserId });

// ---------------------------------------------------------------------------

describe('(a) a player receives zero gm_only nodes', () => {
  test('nodes.list excludes them', async () => {
    const nodes = await asPlayer().query(api.nodes.list, { vaultId: ctx.vaultId });

    expect(nodes.every((n) => n.visibility === 'shared')).toBe(true);
    expect(nodes.map((n) => n.title)).not.toContain('Vos');
    // Seed has 6 nodes, exactly one of which is gm_only.
    expect(nodes).toHaveLength(5);
  });

  test('nodes.get on a secret node returns null, not an error', async () => {
    // Indistinguishable from "does not exist" on purpose: a distinct error code
    // would be an oracle a player could use to enumerate the GM's secrets.
    const vos = await asPlayer().query(api.nodes.get, {
      vaultId: ctx.vaultId,
      nodeId: ctx.nodeIds.vos,
    });
    expect(vos).toBeNull();
  });

  test('gm_only content never appears anywhere in the player payload', async () => {
    // Belt-and-braces: serialize everything the player received and grep it.
    // Catches leaks through fields nobody thought to assert on individually.
    const payload = JSON.stringify(
      await asPlayer().query(api.graph.getGraph, { vaultId: ctx.vaultId }),
    );

    expect(payload).not.toContain('Vos');
    expect(payload).not.toContain('Shadowing Luka');
    expect(payload).not.toContain(ctx.nodeIds.vos);
  });

  test('field-level :::gm blocks are stripped from a shared note', async () => {
    // Luka is shared, but their body has a GM-only block in it.
    const [playerLuka] = (
      await asPlayer().query(api.nodes.list, { vaultId: ctx.vaultId })
    ).filter((n) => n.title === 'Luka');

    expect(playerLuka.content).not.toContain('suspects Vos');
    expect(playerLuka.content).not.toContain(':::gm');
    expect(playerLuka.content).toContain('trains at the Academy');
    // The player is told secrets EXIST here (so the UI can show an affordance)
    // without receiving them.
    expect(playerLuka.hasHiddenBlocks).toBe(true);

    const [gmLuka] = (
      await asGm().query(api.nodes.list, { vaultId: ctx.vaultId })
    ).filter((n) => n.title === 'Luka');
    expect(gmLuka.content).toContain('suspects Vos');
  });
});

describe('(b) a player receives zero gm_only edges', () => {
  test('edges.list excludes them', async () => {
    const edges = await asPlayer().query(api.edges.list, { vaultId: ctx.vaultId });
    expect(edges.every((e) => e.effectiveVisibility === 'shared')).toBe(true);
  });
});

describe('(c) a player receives zero edges touching a gm_only node', () => {
  /**
   * THE CENTRAL TEST. The seeded `Luka --rival_of--> Vos` edge has
   * `visibility: 'shared'` but a gm_only target.
   *
   * A naive implementation filtering on `edge.visibility` passes tests (a) and
   * (b) and still fails here — and failing here means players receive Vos's
   * document Id, the relation label "rival_of", and confirmation that Luka has
   * a hidden rival. If you are here because you changed the edge filter and
   * this broke, the filter was the bug.
   */
  test('a shared edge pointing at a secret node is withheld', async () => {
    const edges = await asPlayer().query(api.edges.list, { vaultId: ctx.vaultId });

    const leaked = edges.filter(
      (e) => e.sourceId === ctx.nodeIds.vos || e.targetId === ctx.nodeIds.vos,
    );
    expect(leaked).toHaveLength(0);

    // ...and that edge really is marked `shared` at the intent level, so this
    // test is exercising the derived rule rather than a trivially-hidden edge.
    const raw = await ctx.t.run(async (c) =>
      (await c.db.query('edges').collect()).find(
        (e) => e.targetId === ctx.nodeIds.vos,
      ),
    );
    expect(raw!.visibility).toBe('shared');
    expect(raw!.effectiveVisibility).toBe('gm_only');
  });

  test('the player graph is closed: every edge endpoint is a visible node', async () => {
    // The structural invariant. No dangling edges means no inferring a secret
    // from a line that goes nowhere — and d3-force can resolve every link.
    const { nodes, edges } = await asPlayer().query(api.graph.getGraph, {
      vaultId: ctx.vaultId,
    });
    const visible = new Set(nodes.map((n) => n._id));

    for (const e of edges) {
      expect(visible.has(e.sourceId)).toBe(true);
      expect(visible.has(e.targetId)).toBe(true);
    }
  });

  test('edgesFor a secret node returns nothing rather than erroring', async () => {
    const edges = await asPlayer().query(api.edges.listFor, {
      vaultId: ctx.vaultId,
      nodeId: ctx.nodeIds.vos,
    });
    expect(edges).toHaveLength(0);
  });
});

describe('(d) the GM sees everything', () => {
  test('all 6 nodes and all 6 edges', async () => {
    const { nodes, edges } = await asGm().query(api.graph.getGraph, {
      vaultId: ctx.vaultId,
    });

    expect(nodes).toHaveLength(6);
    expect(nodes.map((n) => n.title)).toContain('Vos');
    expect(edges).toHaveLength(6);
    expect(
      edges.some((e) => e.targetId === ctx.nodeIds.vos),
    ).toBe(true);
  });
});

describe('(e) reveal-to-players makes the hidden subgraph appear', () => {
  /**
   * Spec §7's "scene reveal". The node flip alone is not enough — the edges
   * were stamped `effectiveVisibility: 'gm_only'` at write time, so they stay
   * hidden until `recomputeEdgesForNode` reindexes them. This test fails if
   * that cascade is ever dropped, which would strand the revealed node as an
   * island in the players' graph.
   */
  test('setVisibility(shared) cascades to incident edges', async () => {
    const before = await asPlayer().query(api.graph.getGraph, { vaultId: ctx.vaultId });
    expect(before.nodes).toHaveLength(5);
    expect(before.edges).toHaveLength(5);

    await asGm().mutation(api.nodes.setVisibility, {
      vaultId: ctx.vaultId,
      nodeId: ctx.nodeIds.vos,
      visibility: 'shared',
    });

    const after = await asPlayer().query(api.graph.getGraph, { vaultId: ctx.vaultId });

    expect(after.nodes).toHaveLength(6);
    expect(after.nodes.map((n) => n.title)).toContain('Vos');
    // The edge came along with it.
    expect(after.edges).toHaveLength(6);
    expect(after.edges.some((e) => e.targetId === ctx.nodeIds.vos)).toBe(true);

    // Still closed after the reveal.
    const visible = new Set(after.nodes.map((n) => n._id));
    for (const e of after.edges) {
      expect(visible.has(e.sourceId) && visible.has(e.targetId)).toBe(true);
    }
  });

  test('re-hiding the node hides its edges again', async () => {
    await asGm().mutation(api.nodes.setVisibility, {
      vaultId: ctx.vaultId,
      nodeId: ctx.nodeIds.vos,
      visibility: 'shared',
    });
    await asGm().mutation(api.nodes.setVisibility, {
      vaultId: ctx.vaultId,
      nodeId: ctx.nodeIds.vos,
      visibility: 'gm_only',
    });

    const after = await asPlayer().query(api.graph.getGraph, { vaultId: ctx.vaultId });
    expect(after.nodes).toHaveLength(5);
    expect(after.edges).toHaveLength(5);
  });

  test('a player cannot reveal anything themselves', async () => {
    await expect(
      asPlayer().mutation(api.nodes.setVisibility, {
        vaultId: ctx.vaultId,
        nodeId: ctx.nodeIds.vos,
        visibility: 'shared',
      }),
    ).rejects.toThrow();
  });
});

describe('(f) client-supplied role/preview args cannot widen a player', () => {
  /**
   * The GM/player toggle is PREVIEW ONLY and one-directional (spec §2d): it
   * narrows a GM, and does nothing for anyone else. Role is read from the
   * `members` row, never from an argument — so a hostile client can send
   * whatever it likes.
   */
  test("preview: 'gm' does not widen a player's results", async () => {
    const nodes = await asPlayer().query(api.nodes.list, {
      vaultId: ctx.vaultId,
      preview: 'gm',
    });

    expect(nodes).toHaveLength(5);
    expect(nodes.map((n) => n.title)).not.toContain('Vos');
    expect(nodes.every((n) => n.visibility === 'shared')).toBe(true);
  });

  test("preview: 'gm' does not unstrip :::gm blocks for a player", async () => {
    const [luka] = (
      await asPlayer().query(api.nodes.list, { vaultId: ctx.vaultId, preview: 'gm' })
    ).filter((n) => n.title === 'Luka');
    expect(luka.content).not.toContain('suspects Vos');
  });

  test("preview: 'player' DOES narrow a GM — the toggle's actual purpose", async () => {
    const previewed = await asGm().query(api.graph.getGraph, {
      vaultId: ctx.vaultId,
      preview: 'player',
    });

    // A true server-side preview, byte-identical to what the player receives —
    // not a CSS trick over a full payload.
    expect(previewed.nodes).toHaveLength(5);
    expect(previewed.edges).toHaveLength(5);
    expect(previewed.nodes.map((n) => n.title)).not.toContain('Vos');

    const playerView = await asPlayer().query(api.graph.getGraph, {
      vaultId: ctx.vaultId,
    });
    expect(previewed.nodes.map((n) => n._id).sort()).toEqual(
      playerView.nodes.map((n) => n._id).sort(),
    );
  });

  test('a non-member is rejected outright', async () => {
    const outsiderId = await ctx.t.run(async (c) =>
      c.db.insert('users', { name: 'Outsider', email: 'nope@acha.local' }),
    );

    await expect(
      ctx.t
        .withIdentity({ subject: outsiderId })
        .query(api.nodes.list, { vaultId: ctx.vaultId }),
    ).rejects.toThrow();
  });

  test('an unauthenticated caller is rejected', async () => {
    await expect(
      ctx.t.query(api.nodes.list, { vaultId: ctx.vaultId }),
    ).rejects.toThrow();
  });
});

describe('write-path guards', () => {
  test('a player cannot create gm_only content', async () => {
    await expect(
      asPlayer().mutation(api.nodes.create, {
        vaultId: ctx.vaultId,
        title: 'Sneaky',
        type: 'character',
        visibility: 'gm_only',
      }),
    ).rejects.toThrow();
  });

  test('a new edge to a secret node is born gm_only', async () => {
    // The GM links a public node to the secret one; the derived field must
    // catch it at insert time, not just at read time.
    const edge = await asGm().mutation(api.edges.create, {
      vaultId: ctx.vaultId,
      sourceId: ctx.nodeIds.ilay,
      targetId: ctx.nodeIds.vos,
      relationLabel: 'hates',
      visibility: 'shared', // intent says shared...
    });
    expect(edge.effectiveVisibility).toBe('gm_only'); // ...reality says no.

    const seen = await asPlayer().query(api.edges.list, { vaultId: ctx.vaultId });
    expect(seen.some((e) => e._id === edge._id)).toBe(false);
  });

  test('deleting a node removes its incident edges', async () => {
    await asGm().mutation(api.nodes.remove, {
      vaultId: ctx.vaultId,
      nodeId: ctx.nodeIds.token,
    });

    const { edges } = await asGm().query(api.graph.getGraph, { vaultId: ctx.vaultId });
    expect(
      edges.some(
        (e) => e.sourceId === ctx.nodeIds.token || e.targetId === ctx.nodeIds.token,
      ),
    ).toBe(false);
  });
});

describe('pure helpers', () => {
  test('computeEffectiveVisibility is gm_only if ANY input is', () => {
    expect(computeEffectiveVisibility('shared', 'shared', 'shared')).toBe('shared');
    expect(computeEffectiveVisibility('gm_only', 'shared', 'shared')).toBe('gm_only');
    expect(computeEffectiveVisibility('shared', 'gm_only', 'shared')).toBe('gm_only');
    expect(computeEffectiveVisibility('shared', 'shared', 'gm_only')).toBe('gm_only');
  });

  test('stripGmBlocks removes fenced sections', () => {
    const src = 'public\n:::gm\nsecret\n:::\nmore public';
    expect(stripGmBlocks(src)).toBe('public\nmore public');
    expect(hasGmBlocks(src)).toBe(true);
    expect(hasGmBlocks('just public')).toBe(false);
  });

  test('an unterminated :::gm block fails CLOSED', () => {
    // The GM is mid-typing and hasn't closed the fence. Truncate rather than
    // stream a half-written secret to the table.
    expect(stripGmBlocks('public\n:::gm\nhalf-typed secret')).toBe('public\n');
  });

  test('multiple blocks are all removed', () => {
    const src = 'a\n:::gm\ns1\n:::\nb\n:::gm\ns2\n:::\nc';
    const out = stripGmBlocks(src);
    expect(out).not.toContain('s1');
    expect(out).not.toContain('s2');
    expect(out).toContain('a');
    expect(out).toContain('b');
    expect(out).toContain('c');
  });
});
