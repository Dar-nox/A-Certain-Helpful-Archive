/**
 * Core types for the ACHA world graph.
 *
 * The simulation datums are *mutable* on purpose: d3-force writes x/y/vx/vy
 * directly onto the objects it is given, and `useGraphData` reconciles Convex
 * snapshots into these same objects by id so positions survive a data update.
 * Never spread-copy a SimNode into a fresh object during reconciliation — that
 * is exactly how the graph ends up teleporting on every keystroke by any peer.
 */
import type { SimulationLinkDatum, SimulationNodeDatum } from 'd3-force';

/** Node identity types (spec §6). `faction` deliberately has no global colour. */
export type NodeType =
  | 'character'
  | 'faction'
  | 'location'
  | 'item'
  | 'event'
  | 'session'
  | 'custom';

/**
 * Relationship status (spec §4, axis 2). This is the ONLY thing edge hue
 * encodes. `rejected` edges never reach the renderer; the server drops them.
 * `conflict` is an AI-flagged contradiction.
 */
export type EdgeStatus = 'confirmed' | 'proposed' | 'conflict';

/**
 * Visual state of a node for a given frame. Part of the rough cache key, so
 * each variant's hand-drawn geometry is generated once and reused.
 */
export type GraphNodeState = 'normal' | 'dimmed' | 'selected' | 'gmOnly';

export interface SimNode extends SimulationNodeDatum {
  id: string;
  label: string;
  type: NodeType;
  /** Resolved CSS colour. For factions this is the per-campaign identity colour. */
  fill: string;
  /** Optional thin allegiance ring in a faction's colour (spec §4). */
  ringColor?: string;
  gmOnly: boolean;
  /** Radius in CSS px. The ellipse is drawn rx = r, ry = r * 0.9. */
  r: number;
  /**
   * Deterministic rough.js seed derived from `id`, so a node's wobble is stable
   * across reloads. The squiggle is part of the node's identity, not noise.
   * Hovering bumps this to re-jitter the outline (spec §5).
   */
  seed: number;

  // d3-force writes these. Declared non-optional where d3 guarantees them after
  // the first tick so the renderer does not need null checks in its hot loop.
  x: number;
  y: number;
  vx: number;
  vy: number;
  fx?: number | null;
  fy?: number | null;
}

export interface SimEdge extends SimulationLinkDatum<SimNode> {
  id: string;
  /** d3-force replaces string ids with node references on init. */
  source: string | SimNode;
  target: string | SimNode;
  status: EdgeStatus;
  /** Relation type ('rival_of', 'member_of', ...). Rendered as TEXT, never hue. */
  label: string;
  gmOnly: boolean;
  seed: number;
}

/** Optional client-side view filters. Server-side visibility is separate (§2d). */
export interface GraphFilters {
  /** If set, only these node types render. */
  types?: NodeType[];
  /** If set, only edges with these statuses render. */
  edgeStatuses?: EdgeStatus[];
  /** Hide gm_only content locally even when the server sent it (GM peeking as player). */
  hideGmOnly?: boolean;
}

/** Everything `drawFrame` needs. Plain data — the renderer owns no state. */
export interface RenderState {
  nodes: SimNode[];
  edges: SimEdge[];
  width: number;
  height: number;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  /** Ids of the selected node + its direct neighbours. null = no spotlight. */
  spotlight: Set<string> | null;
}

/** Narrow the union after d3 has resolved link endpoints. */
export function endpointsOf(edge: SimEdge): [SimNode, SimNode] | null {
  const { source, target } = edge;
  if (typeof source === 'string' || typeof target === 'string') return null;
  return [source, target];
}
