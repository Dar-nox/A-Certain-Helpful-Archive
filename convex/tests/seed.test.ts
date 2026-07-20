import { describe, test, expect } from 'vitest';
import { convexTest } from 'convex-test';
import schema from '../schema';
import { api } from '../_generated/api';
import { DEMO_VAULT_NAME } from '../seed';

/**
 * Tests for `seedDemoForMe` — the browser-callable seed.
 *
 * These exist because the mutation is awkward to verify by hand: it requires an
 * authenticated caller, so neither `npx convex run` nor the Convex dashboard can
 * invoke it (neither carries an identity). Without these tests the only way to
 * exercise it would be clicking through a signed-in browser session.
 *
 * What matters here is the thing the plain `seedDemo` gets wrong: that the
 * CALLING user ends up a GM of the seeded vault. A seed that enrols
 * gm@acha.local instead leaves the signed-in human looking at an empty app.
 */
const modules = import.meta.glob('../**/!(*.*.*)*.*s');

describe('seedDemoForMe', () => {
  test('enrols the calling user as GM of the seeded vault', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run(async (c) =>
      c.db.insert('users', { name: 'Real User', email: 'real@example.com' }),
    );

    const vaultId = await t
      .withIdentity({ subject: userId })
      .mutation(api.seed.seedDemoForMe, {});

    const { vault, member } = await t.run(async (c) => ({
      vault: await c.db.get(vaultId),
      member: await c.db
        .query('members')
        .withIndex('by_vault_user', (q) => q.eq('vaultId', vaultId).eq('userId', userId))
        .unique(),
    }));

    expect(vault?.name).toBe(DEMO_VAULT_NAME);
    // Owner AND member row — membership is what every query actually checks;
    // ownership alone would authorize nothing.
    expect(vault?.ownerId).toBe(userId);
    expect(member?.role).toBe('gm');
  });

  test('the caller can immediately read the seeded world, secrets included', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run(async (c) =>
      c.db.insert('users', { name: 'Real User', email: 'real@example.com' }),
    );
    const asUser = t.withIdentity({ subject: userId });

    const vaultId = await asUser.mutation(api.seed.seedDemoForMe, {});
    const nodes = await asUser.query(api.nodes.list, { vaultId });

    // The end-to-end point of the whole exercise: sign up, seed, see the world.
    expect(nodes).toHaveLength(6);
    // And see it AS A GM — Vos is the gm_only node.
    expect(nodes.map((n) => n.title)).toContain('Vos');
  });

  test('is idempotent — a second call returns the same vault', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run(async (c) =>
      c.db.insert('users', { name: 'Real User', email: 'real@example.com' }),
    );
    const asUser = t.withIdentity({ subject: userId });

    const first = await asUser.mutation(api.seed.seedDemoForMe, {});
    const second = await asUser.mutation(api.seed.seedDemoForMe, {});

    expect(second).toBe(first);
    // Not merely the same id returned — no second copy was written. This is
    // what stops a public mutation seeding unbounded vaults.
    const vaults = await t.run(async (c) => c.db.query('vaults').collect());
    expect(vaults).toHaveLength(1);
  });

  test('rejects an unauthenticated caller', async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(api.seed.seedDemoForMe, {})).rejects.toThrow();
  });

  test('two different users each get their own vault', async () => {
    const t = convexTest(schema, modules);
    const [a, b] = await t.run(async (c) => [
      await c.db.insert('users', { name: 'A', email: 'a@example.com' }),
      await c.db.insert('users', { name: 'B', email: 'b@example.com' }),
    ]);

    const vaultA = await t.withIdentity({ subject: a }).mutation(api.seed.seedDemoForMe, {});
    const vaultB = await t.withIdentity({ subject: b }).mutation(api.seed.seedDemoForMe, {});

    // Idempotency keys on the owner, not on the vault name globally — otherwise
    // the second user would be handed someone else's world.
    expect(vaultA).not.toBe(vaultB);
  });
});
