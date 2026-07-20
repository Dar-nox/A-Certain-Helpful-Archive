/**
 * Rough.js Drawable cache.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS FILE EXISTS (do not "simplify" it away)
 * ---------------------------------------------------------------------------
 * rough.js generates a *sketch* — a randomized set of stroke ops — every time
 * you ask it for a shape. Calling `rc.ellipse(...)` inside the render loop has
 * two failure modes, and the second one is worse than the first:
 *
 *   1. Cost. Sketch generation is real work (multi-stroke path building +
 *      hachure fill). Doing it for every node and edge at 60fps burns frames
 *      the moment a vault grows past a few dozen nodes.
 *
 *   2. Shimmer. Each regeneration produces DIFFERENT random offsets, so a
 *      stationary node's outline crawls and boils. It stops reading as
 *      "drawn by hand once" and starts reading as television static. The
 *      hand-drawn aesthetic depends on the wobble being STABLE.
 *
 * The fix, both times, is the same: generate geometry ONCE in a
 * position-independent local frame, cache the Drawable, and let the renderer
 * move it with a canvas transform.
 *
 *   - Nodes: ellipse centred at (0, 0). Renderer does translate(x, y).
 *   - Edges: line from (0, 0) to (len, 0). Renderer does translate(ax, ay)
 *     then rotate(atan2(dy, dx)).
 *
 * The edge trick is the subtle one. A cache keyed on absolute endpoints would
 * miss on literally every frame of the simulation, because the endpoints move
 * continuously — you'd have a cache that only ever grows and never hits, i.e.
 * strictly worse than no cache. Working in the edge's local frame reduces the
 * key to (length, style), and quantizing length into 8px buckets means a
 * settling edge stops producing new keys almost immediately. The visual cost
 * of snapping a sketch to the nearest 8px of length is nil — it's a wobbly
 * line either way.
 */
import rough from 'roughjs';
import type { RoughGenerator } from 'roughjs/bin/generator';
import type { Drawable, Options } from 'roughjs/bin/core';
import type { EdgeStatus, GraphNodeState, SimEdge, SimNode } from './types';
import { edgeDash, edgeStroke, edgeWidth } from './colors';

/** Bucket size for edge-length quantization, in CSS px. */
const EDGE_LENGTH_BUCKET = 8;

/** Cap on cached Drawables. ~600 covers a large vault's nodes + edge buckets. */
const MAX_ENTRIES = 600;

/**
 * FNV-1a-ish string hash -> positive 31-bit int.
 *
 * Used to derive a node's rough seed from its stable Convex id. This is what
 * makes a node's squiggle part of its identity: reload the app, close and
 * reopen the vault, and "Luka" is drawn with the same wobble as before. A
 * random seed would make the world feel subtly different every visit.
 */
export function hashStringToInt(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return Math.abs(hash | 0);
}

/** Per-state visual modifiers. `dimmed` is a cache-key input, not a draw-time alpha. */
function stateOptions(state: GraphNodeState): Options {
  switch (state) {
    case 'selected':
      // Slightly bolder outline; the spotlight already carries most of the signal.
      return { roughness: 1.5, strokeWidth: 2.2 };
    case 'dimmed':
      // Fewer strokes reads as "receded" and is cheaper to draw.
      return { roughness: 1.1, strokeWidth: 1, disableMultiStroke: true };
    case 'gmOnly':
      // Texture, never hue (spec §4). Hatching + a lock glyph from the renderer.
      return { roughness: 1.6, strokeWidth: 1.6, fillStyle: 'hachure', hachureGap: 5 };
    case 'normal':
    default:
      return { roughness: 1.5, strokeWidth: 1.6 };
  }
}

export class RoughCache {
  private readonly generator: RoughGenerator;

  /** Insertion-ordered LRU. Oldest key is the first entry. */
  private readonly entries = new Map<string, Drawable>();

  /** id -> keys, so invalidateNode is O(k) instead of scanning the whole cache. */
  private readonly byNodeId = new Map<string, Set<string>>();

  constructor() {
    this.generator = rough.generator();
  }

  /** LRU get: a hit moves the key to the most-recent end. */
  private touch(key: string): Drawable | undefined {
    const hit = this.entries.get(key);
    if (hit) {
      this.entries.delete(key);
      this.entries.set(key, hit);
    }
    return hit;
  }

  private store(key: string, drawable: Drawable, nodeId?: string): Drawable {
    this.entries.set(key, drawable);
    if (nodeId) {
      let keys = this.byNodeId.get(nodeId);
      if (!keys) {
        keys = new Set();
        this.byNodeId.set(nodeId, keys);
      }
      keys.add(key);
    }
    this.evictIfNeeded();
    return drawable;
  }

  private evictIfNeeded(): void {
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
      // Keep the reverse index honest, or invalidateNode leaks stale keys.
      for (const [nodeId, keys] of this.byNodeId) {
        if (keys.delete(oldest.value) && keys.size === 0) this.byNodeId.delete(nodeId);
      }
    }
  }

  /**
   * Node ellipse in LOCAL coordinates, centred at the origin.
   * Key: `id:r:fill:seed:state` — every input that changes the pixels.
   */
  getNodeDrawable(node: SimNode, state: GraphNodeState): Drawable {
    const key = `n|${node.id}|${node.r}|${node.fill}|${node.seed}|${state}`;
    const hit = this.touch(key);
    if (hit) return hit;

    const drawable = this.generator.ellipse(0, 0, node.r * 2, node.r * 2 * 0.9, {
      fill: node.fill,
      fillStyle: node.gmOnly ? 'hachure' : 'solid',
      stroke: node.fill,
      seed: node.seed,
      ...stateOptions(node.gmOnly && state === 'normal' ? 'gmOnly' : state),
    });
    return this.store(key, drawable, node.id);
  }

  /** Faction allegiance ring — a thin outline slightly outside the node body. */
  getRingDrawable(node: SimNode, ringColor: string, state: GraphNodeState): Drawable {
    const key = `ring|${node.id}|${node.r}|${ringColor}|${node.seed}|${state}`;
    const hit = this.touch(key);
    if (hit) return hit;

    const drawable = this.generator.ellipse(0, 0, (node.r + 5) * 2, (node.r + 5) * 2 * 0.9, {
      stroke: ringColor,
      strokeWidth: state === 'dimmed' ? 1.2 : 2,
      roughness: 1.4,
      seed: node.seed + 7,
      fill: undefined,
    });
    return this.store(key, drawable, node.id);
  }

  /**
   * Edge line in LOCAL coordinates: (0,0) -> (bucketedLength, 0).
   * The renderer supplies translate + rotate. See the file header for why the
   * length is quantized — without it this cache never hits.
   *
   * Returns the drawable AND the bucketed length, because the renderer must
   * scale/position labels against the length the geometry was actually drawn
   * at, not the exact live distance.
   */
  getEdgeDrawable(
    edge: SimEdge,
    length: number,
    dimmed: boolean,
  ): { drawable: Drawable; length: number } {
    const bucketed = Math.max(
      EDGE_LENGTH_BUCKET,
      Math.round(length / EDGE_LENGTH_BUCKET) * EDGE_LENGTH_BUCKET,
    );
    const status: EdgeStatus = edge.status;
    const key = `e|${bucketed}|${status}|${edge.seed}|${dimmed ? 'd' : 'n'}|${edge.gmOnly ? 'g' : ''}`;
    const hit = this.touch(key);
    if (hit) return { drawable: hit, length: bucketed };

    const dash = edgeDash(status);
    const drawable = this.generator.line(0, 0, bucketed, 0, {
      stroke: edgeStroke(status),
      strokeWidth: dimmed ? 1 : edgeWidth(status),
      roughness: 1.3,
      bowing: 1.2,
      seed: edge.seed,
      disableMultiStroke: dimmed,
      ...(dash ? { strokeLineDash: dash } : {}),
    });
    this.store(key, drawable);
    return { drawable, length: bucketed };
  }

  /**
   * Drop every cached variant of one node. Called by the hover-wobble timer
   * after bumping `node.seed`, and by reconciliation when a node's visual
   * properties change.
   */
  invalidateNode(id: string): void {
    const keys = this.byNodeId.get(id);
    if (!keys) return;
    for (const key of keys) this.entries.delete(key);
    this.byNodeId.delete(id);
  }

  clear(): void {
    this.entries.clear();
    this.byNodeId.clear();
  }

  /** Test/diagnostic hook. */
  get size(): number {
    return this.entries.size;
  }
}
