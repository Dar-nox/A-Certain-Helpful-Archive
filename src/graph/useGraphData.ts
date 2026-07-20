/**
 * Convex -> simulation data binding.
 *
 * ---------------------------------------------------------------------------
 * WHY RECONCILIATION IS BY ID AND MUTATES IN PLACE
 * ---------------------------------------------------------------------------
 * ACHA's graph is live and shared: a Convex `useQuery` subscription re-fires
 * whenever ANYONE in the group edits a note. The obvious implementation —
 * map the snapshot into fresh objects and hand them to d3 — is silently wrong:
 *
 *   d3-force stores layout state (x, y, vx, vy, fx, fy) ON the node objects
 *   themselves. Fresh objects have no positions, so d3 re-seeds them on a
 *   phyllotaxis spiral and the entire graph TELEPORTS and re-settles. During a
 *   live session, with a GM typing, that is a graph that never stops jumping.
 *
 * So we keep a persistent Map<id, SimNode>, and on each snapshot we MUTATE the
 * surviving nodes' presentational fields while leaving their physics fields
 * untouched. Objects survive; only data changes. The same applies to edges,
 * whose `source`/`target` d3 rewrites from id strings into node references.
 *
 * If you are tempted to replace this with `nodes.map(toSimNode)` — that is the
 * bug. It will look fine on a static fixture and fall apart in a real session.
 */
import { useMemo, useRef, useState } from 'react';
// The shared shell fixture. `demoEdges` includes an edge to `signal-token`, a
// node that exists only as an AI *suggestion* — reconcile() drops it as
// dangling, which is both correct and a useful exercise of that guard.
import { demoEdges as demoEdgesRaw, demoNodes as demoNodesRaw } from '@/lib/demoData';
import { nodeFill } from './colors';
import { hashStringToInt } from './roughCache';
import type { EdgeStatus, NodeType, SimEdge, SimNode } from './types';

/* -------------------------------------------------------------------------- */
/* Wire shapes                                                                */
/* -------------------------------------------------------------------------- */

/**
 * The node shape `api.graph.getGraph` returns. Deliberately structural (plain
 * strings, not `Id<'nodes'>`) so this module compiles and can be unit-tested
 * without the Convex codegen present.
 *
 * SECURITY (spec §2d): `gm_only` rows are filtered SERVER-SIDE. Anything that
 * arrives here is already authorized for this viewer. `gmOnly` below drives
 * presentation (🔒 + hatching) only — never rely on it for access control.
 */
export interface RawGraphNode {
  id: string;
  title: string;
  type: NodeType;
  visibility: 'gm_only' | 'shared';
  /** Faction identity colour, or a character's allegiance accent. */
  factionColor?: string | null;
  /** Optional explicit radius; otherwise derived from degree. */
  radius?: number;
}

export interface RawGraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  relationLabel: string;
  /** `rejected` edges are dropped server-side and never appear here. */
  status: EdgeStatus;
  visibility: 'gm_only' | 'shared';
}

export interface RawGraphSnapshot {
  nodes: RawGraphNode[];
  edges: RawGraphEdge[];
}

export interface GraphData {
  /** Stable array identities — contents are mutated in place. */
  nodes: SimNode[];
  edges: SimEdge[];
  /** Bumped only when membership/presentation changed, never on a tick. */
  dataVersion: number;
  isLoading: boolean;
}

/* -------------------------------------------------------------------------- */
/* Sizing                                                                     */
/* -------------------------------------------------------------------------- */

const MIN_RADIUS = 20;
const MAX_RADIUS = 34;

/** Degree-scaled radius: well-connected nodes read as more important. */
function radiusForDegree(degree: number): number {
  return Math.min(MAX_RADIUS, MIN_RADIUS + degree * 2.2);
}

/* -------------------------------------------------------------------------- */
/* Reconciliation                                                             */
/* -------------------------------------------------------------------------- */

interface GraphStore {
  nodeById: Map<string, SimNode>;
  edgeById: Map<string, SimEdge>;
  nodes: SimNode[];
  edges: SimEdge[];
}

function createStore(): GraphStore {
  return { nodeById: new Map(), edgeById: new Map(), nodes: [], edges: [] };
}

/**
 * Fold a snapshot into the store. Returns true if anything visible changed —
 * the caller uses that to decide whether to bump dataVersion and reheat.
 */
function reconcile(
  store: GraphStore,
  snapshot: RawGraphSnapshot,
  size: { width: number; height: number },
): boolean {
  let changed = false;

  /* --- degree map, for radius + neighbour-aware spawning --- */
  const degree = new Map<string, number>();
  const neighbours = new Map<string, string[]>();
  const incomingNodeIds = new Set(snapshot.nodes.map((n) => n.id));

  for (const edge of snapshot.edges) {
    // Guard against dangling endpoints. An AI-proposed edge can reference a
    // node that has not been accepted into canon yet; handing d3-force a link
    // to an unknown id throws ("node not found") and kills the whole graph.
    if (!incomingNodeIds.has(edge.sourceId) || !incomingNodeIds.has(edge.targetId)) continue;

    degree.set(edge.sourceId, (degree.get(edge.sourceId) ?? 0) + 1);
    degree.set(edge.targetId, (degree.get(edge.targetId) ?? 0) + 1);

    const forward = neighbours.get(edge.sourceId);
    if (forward) forward.push(edge.targetId);
    else neighbours.set(edge.sourceId, [edge.targetId]);

    const backward = neighbours.get(edge.targetId);
    if (backward) backward.push(edge.sourceId);
    else neighbours.set(edge.targetId, [edge.sourceId]);
  }

  /* --- nodes --- */
  const seenNodes = new Set<string>();

  for (const raw of snapshot.nodes) {
    seenNodes.add(raw.id);

    const fill = nodeFill(raw.type, raw.factionColor);
    const gmOnly = raw.visibility === 'gm_only';
    const r = raw.radius ?? radiusForDegree(degree.get(raw.id) ?? 0);
    // A character tied to a faction carries a thin ring in that faction's
    // colour (spec §4). Faction nodes use the colour as fill, so no ring.
    const ringColor = raw.type !== 'faction' && raw.factionColor ? raw.factionColor : undefined;

    const existing = store.nodeById.get(raw.id);

    if (existing) {
      // MUTATE. x/y/vx/vy/fx/fy are conspicuously absent — that is the point.
      if (
        existing.label !== raw.title ||
        existing.type !== raw.type ||
        existing.fill !== fill ||
        existing.gmOnly !== gmOnly ||
        existing.r !== r ||
        existing.ringColor !== ringColor
      ) {
        existing.label = raw.title;
        existing.type = raw.type;
        existing.fill = fill;
        existing.gmOnly = gmOnly;
        existing.r = r;
        existing.ringColor = ringColor;
        changed = true;
      }
      continue;
    }

    // New node. Spawn it next to a neighbour that already has a position, so it
    // slides into its part of the graph instead of flying in from (0,0) —
    // which both looks wrong and shoves the existing layout aside on arrival.
    let spawnX = size.width / 2;
    let spawnY = size.height / 2;
    for (const neighbourId of neighbours.get(raw.id) ?? []) {
      const anchor = store.nodeById.get(neighbourId);
      if (anchor) {
        spawnX = anchor.x;
        spawnY = anchor.y;
        break;
      }
    }
    // Small jitter so simultaneously-added siblings don't land exactly on top
    // of each other (coincident nodes give forceManyBody an infinite impulse).
    const angle = (hashStringToInt(raw.id) % 360) * (Math.PI / 180);

    const node: SimNode = {
      id: raw.id,
      label: raw.title,
      type: raw.type,
      fill,
      ringColor,
      gmOnly,
      r,
      seed: hashStringToInt(raw.id),
      x: spawnX + Math.cos(angle) * 30,
      y: spawnY + Math.sin(angle) * 30,
      vx: 0,
      vy: 0,
    };

    store.nodeById.set(raw.id, node);
    changed = true;
  }

  /* --- drop departed nodes --- */
  for (const id of [...store.nodeById.keys()]) {
    if (!seenNodes.has(id)) {
      store.nodeById.delete(id);
      changed = true;
    }
  }

  /* --- edges --- */
  const seenEdges = new Set<string>();

  for (const raw of snapshot.edges) {
    const source = store.nodeById.get(raw.sourceId);
    const target = store.nodeById.get(raw.targetId);
    if (!source || !target) continue; // dangling; see guard above

    seenEdges.add(raw.id);
    const gmOnly = raw.visibility === 'gm_only';
    const existing = store.edgeById.get(raw.id);

    if (existing) {
      if (
        existing.status !== raw.status ||
        existing.label !== raw.relationLabel ||
        existing.gmOnly !== gmOnly
      ) {
        existing.status = raw.status;
        existing.label = raw.relationLabel;
        existing.gmOnly = gmOnly;
        changed = true;
      }
      // Re-point at the live node objects. Cheap, and keeps the link force
      // correct if an endpoint was removed and re-added between snapshots.
      existing.source = source;
      existing.target = target;
      continue;
    }

    store.edgeById.set(raw.id, {
      id: raw.id,
      source,
      target,
      status: raw.status,
      label: raw.relationLabel,
      gmOnly,
      seed: hashStringToInt(raw.id),
    });
    changed = true;
  }

  for (const id of [...store.edgeById.keys()]) {
    if (!seenEdges.has(id)) {
      store.edgeById.delete(id);
      changed = true;
    }
  }

  /* --- refresh the arrays IN PLACE so their identity is stable --- */
  if (changed) {
    store.nodes.length = 0;
    for (const node of store.nodeById.values()) store.nodes.push(node);
    store.edges.length = 0;
    for (const edge of store.edgeById.values()) store.edges.push(edge);
  }

  return changed;
}

/* -------------------------------------------------------------------------- */
/* Shared hook body                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Turns a stream of snapshots into stable, mutation-reconciled sim arrays.
 * Both the Convex hook and the demo hook delegate here.
 */
function useReconciledGraph(
  snapshot: RawGraphSnapshot | undefined,
  size: { width: number; height: number },
): GraphData {
  const storeRef = useRef<GraphStore | null>(null);
  storeRef.current ??= createStore();
  const store = storeRef.current;

  const [dataVersion, setDataVersion] = useState(0);

  // Track the last snapshot object so we reconcile once per delivery, not once
  // per render. Convex returns a referentially-new object only on real change.
  const lastSnapshotRef = useRef<RawGraphSnapshot | null>(null);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  if (snapshot && snapshot !== lastSnapshotRef.current) {
    lastSnapshotRef.current = snapshot;
    const changed = reconcile(store, snapshot, sizeRef.current);
    if (changed) {
      // Safe during render: this is the "derive state from props" escape hatch.
      // React re-invokes this component immediately without painting.
      setDataVersion((v) => v + 1);
    }
  }

  return useMemo(
    () => ({
      nodes: store.nodes,
      edges: store.edges,
      dataVersion,
      isLoading: snapshot === undefined,
    }),
    [store, dataVersion, snapshot],
  );
}

/* -------------------------------------------------------------------------- */
/* Convex-backed hook (the isolated surface)                                  */
/* -------------------------------------------------------------------------- */

/*
 * NOTE: `convex/_generated` does not exist yet, so the two imports below will
 * not typecheck until `convex dev` has run once. This is the ONLY part of
 * src/graph that depends on the backend — everything else, including the whole
 * render path, works against `useDemoGraphData()` today.
 *
 * When codegen lands, uncomment these and delete the stubs beneath.
 */
// import { useQuery } from 'convex/react';
// import { api } from '@convex/_generated/api';

/**
 * Subscribe to a vault's graph.
 *
 * The query itself is responsible for the visibility rule (spec §2d): it must
 * compose the shared visibility filter so a player's payload never contains
 * gm_only rows. Filtering here would leak secrets over the wire.
 */
export function useGraphData(
  vaultId: string,
  size: { width: number; height: number },
): GraphData {
  // --- replace this block with the real subscription once codegen exists ---
  // const snapshot = useQuery(api.graph.getGraph, { vaultId }) as
  //   | RawGraphSnapshot
  //   | undefined;
  const snapshot = useConvexGraphSnapshot(vaultId);
  return useReconciledGraph(snapshot, size);
}

/**
 * Placeholder for the Convex subscription. Returns `undefined` (= loading),
 * which is exactly what `useQuery` yields before the first result arrives, so
 * consumers already handle it correctly.
 */
function useConvexGraphSnapshot(vaultId: string): RawGraphSnapshot | undefined {
  void vaultId;
  return undefined;
}

/* -------------------------------------------------------------------------- */
/* Demo fallback                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Backend-free graph built from `src/lib/demoData.ts` — the same fixture the
 * rest of the shell renders, so the graph pane agrees with the file tree and
 * the AI panel instead of showing a second, contradictory world.
 */
export function useDemoGraphData(size: { width: number; height: number }): GraphData {
  const snapshot = useMemo<RawGraphSnapshot>(() => {
    const nodes: RawGraphNode[] = demoNodesRaw.map((n) => ({
      id: n.id,
      title: n.title,
      type: n.type,
      visibility: n.visibility,
      factionColor: n.identityColor ?? null,
    }));
    const edges: RawGraphEdge[] = demoEdgesRaw.map((e) => ({
      id: e.id,
      sourceId: e.source,
      targetId: e.target,
      relationLabel: e.label,
      status: e.status,
      visibility: e.visibility,
    }));
    return { nodes, edges };
  }, []);

  return useReconciledGraph(snapshot, size);
}

/** Exported for unit tests — reconciliation is the part most worth testing. */
export const __testing = { reconcile, createStore, radiusForDegree };
