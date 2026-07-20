import { describe, expect, it } from 'vitest';
import { __testing } from './useGraphData';
import { pickNode, neighbourSet } from './hitTest';
import { RoughCache, hashStringToInt } from './roughCache';
import type { SimNode } from './types';

const { reconcile, createStore } = __testing;
const SIZE = { width: 800, height: 600 };

const snap = (extraNode = false) => ({
  nodes: [
    { id: 'a', title: 'A', type: 'character' as const, visibility: 'shared' as const },
    { id: 'b', title: 'B', type: 'location' as const, visibility: 'shared' as const },
    ...(extraNode
      ? [{ id: 'c', title: 'C', type: 'item' as const, visibility: 'gm_only' as const }]
      : []),
  ],
  edges: [
    {
      id: 'e1', sourceId: 'a', targetId: 'b', relationLabel: 'ally_of',
      status: 'confirmed' as const, visibility: 'shared' as const,
    },
    // dangling: 'ghost' is not a node — must be dropped, not thrown on.
    {
      id: 'e-dangling', sourceId: 'a', targetId: 'ghost', relationLabel: 'x',
      status: 'proposed' as const, visibility: 'shared' as const,
    },
    ...(extraNode
      ? [{
          id: 'e2', sourceId: 'b', targetId: 'c', relationLabel: 'holds',
          status: 'proposed' as const, visibility: 'gm_only' as const,
        }]
      : []),
  ],
});

describe('reconcile', () => {
  it('drops dangling edges instead of throwing', () => {
    const store = createStore();
    reconcile(store, snap(), SIZE);
    expect(store.nodes).toHaveLength(2);
    expect(store.edges.map((e) => e.id)).toEqual(['e1']);
  });

  it('PRESERVES positions and node object identity across snapshots', () => {
    const store = createStore();
    reconcile(store, snap(), SIZE);

    const a = store.nodeById.get('a')!;
    a.x = 123; a.y = 456; a.vx = 7; a.vy = 8;

    // A peer edits the world: new node arrives.
    reconcile(store, snap(true), SIZE);

    const aAfter = store.nodeById.get('a')!;
    expect(aAfter).toBe(a); // same object — this is the whole point
    expect([aAfter.x, aAfter.y, aAfter.vx, aAfter.vy]).toEqual([123, 456, 7, 8]);
    expect(store.nodes).toHaveLength(3);
  });

  it('spawns a new node near an existing neighbour, not at the origin', () => {
    const store = createStore();
    reconcile(store, snap(), SIZE);
    const b = store.nodeById.get('b')!;
    b.x = 700; b.y = 500;

    reconcile(store, snap(true), SIZE);
    const c = store.nodeById.get('c')!;
    // within the 30px spawn jitter of its only neighbour, b
    expect(Math.hypot(c.x - b.x, c.y - b.y)).toBeLessThanOrEqual(31);
  });

  it('marks gm_only from visibility and resolves link endpoints to objects', () => {
    const store = createStore();
    reconcile(store, snap(true), SIZE);
    expect(store.nodeById.get('c')!.gmOnly).toBe(true);
    const e2 = store.edgeById.get('e2')!;
    expect(typeof e2.source).toBe('object');
    expect((e2.source as SimNode).id).toBe('b');
  });
});

describe('hitTest', () => {
  const nodes = [
    { id: 'n1', x: 100, y: 100, r: 20 },
    { id: 'n2', x: 105, y: 100, r: 20 },
  ] as SimNode[];

  it('picks the topmost (last-drawn) node when they overlap', () => {
    expect(pickNode(nodes, 102, 100)!.id).toBe('n2');
  });

  it('respects the elliptical ry = r * 0.9 and misses outside it', () => {
    expect(pickNode(nodes, 105, 100 + 18 + 4)).not.toBeNull(); // inside ry+slop
    expect(pickNode(nodes, 105, 100 + 40)).toBeNull();
  });

  it('neighbourSet includes the node and its direct neighbours only', () => {
    const edges = [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
    ];
    expect([...neighbourSet(edges, 'a')].sort()).toEqual(['a', 'b']);
  });
});

describe('roughCache', () => {
  it('hashStringToInt is stable and positive (seeds survive reloads)', () => {
    expect(hashStringToInt('luka')).toBe(hashStringToInt('luka'));
    expect(hashStringToInt('luka')).toBeGreaterThanOrEqual(0);
    expect(hashStringToInt('luka')).not.toBe(hashStringToInt('ilay'));
  });

  it('reuses one Drawable for a moving edge (the bucketing that makes it hit)', () => {
    const cache = new RoughCache();
    const edge = { id: 'e', status: 'confirmed' as const, seed: 1, gmOnly: false } as never;
    const first = cache.getEdgeDrawable(edge, 100.4, false);
    const second = cache.getEdgeDrawable(edge, 102.9, false); // same 8px bucket
    expect(second.drawable).toBe(first.drawable);
    expect(cache.size).toBe(1);

    cache.getEdgeDrawable(edge, 140, false); // different bucket
    expect(cache.size).toBe(2);
  });

  it('invalidateNode drops that node cached sketches (hover wobble)', () => {
    const cache = new RoughCache();
    const node = { id: 'n', r: 20, fill: '#fff', seed: 3, gmOnly: false } as SimNode;
    cache.getNodeDrawable(node, 'normal');
    expect(cache.size).toBe(1);
    cache.invalidateNode('n');
    expect(cache.size).toBe(0);
  });
});
