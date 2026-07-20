/**
 * Public surface of the ACHA world graph.
 *
 * Consumers should import from '@/graph' — the internals (rough cache, render
 * loop, simulation constants) are exported for tests and advanced hosts, but
 * WorldGraph is the intended entry point.
 */

/* --- the component --- */
export { WorldGraph, type WorldGraphProps } from './WorldGraph';
export { GraphCanvas, useElementSize, type GraphCanvasProps, type Size } from './GraphCanvas';

/* --- types --- */
export type {
  EdgeStatus,
  GraphFilters,
  GraphNodeState,
  NodeType,
  RenderState,
  SimEdge,
  SimNode,
} from './types';
export { endpointsOf } from './types';

/* --- data --- */
export {
  useDemoGraphData,
  useGraphData,
  type GraphData,
  type RawGraphEdge,
  type RawGraphNode,
  type RawGraphSnapshot,
} from './useGraphData';

/* --- design tokens + meaningful colour (spec §4) --- */
export {
  edgeDash,
  edgeStroke,
  edgeWidth,
  getPalette,
  nodeFill,
  resetPalette,
  type GraphPalette,
} from './colors';

/* --- lower-level pieces --- */
export { RoughCache, hashStringToInt } from './roughCache';
export { createRenderLoop, drawFrame, type RenderLoop } from './render';
export { neighbourSet, pickNode } from './hitTest';
export { prefersReducedMotion, useSimulation, type SimulationHandle } from './useSimulation';
