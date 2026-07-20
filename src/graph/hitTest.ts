/**
 * Pointer hit testing against the node layer.
 *
 * Nodes are drawn as ellipses with rx = r, ry = r * 0.9, so the test is the
 * standard normalized ellipse inequality rather than a distance check — a
 * circular test would claim ~10% of vertical space the node does not occupy.
 */
import type { SimNode } from './types';

/**
 * Extra forgiveness around a node, in CSS px. The hand-drawn outline wobbles
 * outside its nominal ellipse, so a mathematically exact test feels like it
 * misses. It also makes small nodes reachable on touch.
 */
const HIT_SLOP = 4;

/**
 * Return the topmost node under (x, y), or null.
 *
 * Iterates in REVERSE draw order because the renderer paints the array
 * front-to-back — the last node drawn sits visually on top, so it must be the
 * first considered for a hit. Getting this backwards makes overlapping nodes
 * pick the one underneath.
 *
 * PERFORMANCE: this is O(n) per pointermove. That is genuinely fine up to a few
 * hundred nodes (a 500-node scan is a handful of microseconds and only runs on
 * pointer events, not per frame). Past roughly 500 nodes, replace the linear
 * scan with a uniform spatial grid: bucket nodes into cells of ~2 * maxRadius
 * on insert, and test only the 3x3 cell neighbourhood around the pointer. The
 * signature below is deliberately the whole interface, so that swap is local
 * to this file.
 */
export function pickNode(nodes: SimNode[], x: number, y: number): SimNode | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (!node) continue;

    const rx = node.r + HIT_SLOP;
    const ry = node.r * 0.9 + HIT_SLOP;

    const dx = (x - node.x) / rx;
    const dy = (y - node.y) / ry;

    if (dx * dx + dy * dy <= 1) return node;
  }
  return null;
}

/**
 * Ids of `nodeId` plus everything directly connected to it — the spotlight set
 * (spec §5, click-to-spotlight). Computed once per selection change, not per
 * frame, and passed to the renderer as a Set for O(1) membership tests.
 */
export function neighbourSet(
  edges: { source: string | SimNode; target: string | SimNode }[],
  nodeId: string,
): Set<string> {
  const ids = new Set<string>([nodeId]);

  for (const edge of edges) {
    const sourceId = typeof edge.source === 'string' ? edge.source : edge.source.id;
    const targetId = typeof edge.target === 'string' ? edge.target : edge.target.id;

    if (sourceId === nodeId) ids.add(targetId);
    else if (targetId === nodeId) ids.add(sourceId);
  }

  return ids;
}

export { HIT_SLOP };
