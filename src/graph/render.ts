/**
 * Canvas renderer.
 *
 * ---------------------------------------------------------------------------
 * WHY RENDERING IS DECOUPLED FROM sim.on('tick')
 * ---------------------------------------------------------------------------
 * d3-force fires 'tick' as fast as it can compute, which is not the same clock
 * as the display. Drawing directly from the tick handler means either drawing
 * frames the compositor throws away, or (worse) drawing twice between two
 * vsyncs. So: `tick` only sets `dirty = true`, and a single rAF drains it —
 * exactly one paint per displayed frame, no matter how the sim is running.
 *
 * The loop also EXITS. When nothing is dirty and the simulation has cooled
 * below alphaMin, we stop scheduling frames entirely. The mockup's loop calls
 * requestAnimationFrame unconditionally forever; over a four-hour session
 * that's a pegged core rendering a picture that has not changed in 3h58m.
 */
import type { RoughCanvas } from 'roughjs/bin/canvas';
import { getPalette } from './colors';
import type { RoughCache } from './roughCache';
import { endpointsOf, type GraphNodeState, type RenderState, type SimNode } from './types';

/** Alpha applied to dimmed (non-spotlit) content. */
const DIM_ALPHA = 0.22;

/** Don't draw an edge label unless the edge is at least this long. */
const MIN_LABEL_EDGE_LENGTH = 56;

const NODE_LABEL_SIZE = 14;
const EDGE_LABEL_SIZE = 10.5;

/** Resolve the visual state of a node for this frame. */
function nodeStateFor(node: SimNode, state: RenderState): GraphNodeState {
  if (state.selectedNodeId === node.id) return 'selected';
  if (state.spotlight && !state.spotlight.has(node.id)) return 'dimmed';
  if (node.gmOnly) return 'gmOnly';
  return 'normal';
}

/**
 * Draw one complete frame.
 *
 * Order matters: edges first so node bodies occlude the line ends, then edge
 * labels, then nodes, then node labels on top.
 */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  rc: RoughCanvas,
  cache: RoughCache,
  state: RenderState,
): void {
  const palette = getPalette();
  const { width, height } = state;

  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = palette.panelAlt;
  ctx.fillRect(0, 0, width, height);

  drawEdges(ctx, rc, cache, state);
  drawEdgeLabels(ctx, state, palette.textDim, palette.panelAlt);
  drawNodes(ctx, rc, cache, state);
  drawNodeLabels(ctx, state, palette.fontHand);

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Edges                                                                      */
/* -------------------------------------------------------------------------- */

function drawEdges(
  ctx: CanvasRenderingContext2D,
  rc: RoughCanvas,
  cache: RoughCache,
  state: RenderState,
): void {
  for (const edge of state.edges) {
    const ends = endpointsOf(edge);
    if (!ends) continue; // d3 has not resolved this link yet
    const [a, b] = ends;

    // An edge is dimmed unless BOTH endpoints are in the spotlight — an edge
    // with one foot outside the neighbourhood is not part of it.
    const dimmed = Boolean(state.spotlight && (!state.spotlight.has(a.id) || !state.spotlight.has(b.id)));

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length < 1) continue;

    const { drawable } = cache.getEdgeDrawable(edge, length, dimmed);

    ctx.save();
    if (dimmed) ctx.globalAlpha = DIM_ALPHA;
    // The cached drawable lives in a local frame from (0,0) to (bucketedLen,0).
    // Move and spin that frame onto the real endpoints. This is what lets the
    // cache hit while the endpoints are in continuous motion — see roughCache.
    ctx.translate(a.x, a.y);
    ctx.rotate(Math.atan2(dy, dx));
    rc.draw(drawable);
    ctx.restore();
  }
}

/**
 * Relation type is conveyed by a LABEL, never by hue (spec §4). Hue is spent
 * entirely on status, so `rival_of` and `member_of` must be told apart by
 * reading them.
 */
function drawEdgeLabels(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  ink: string,
  plate: string,
): void {
  ctx.save();
  ctx.font = `${EDGE_LABEL_SIZE}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const edge of state.edges) {
    const ends = endpointsOf(edge);
    if (!ends || !edge.label) continue;
    const [a, b] = ends;

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    // Short edges have no room; a label there just collides with both nodes.
    if (length < MIN_LABEL_EDGE_LENGTH) continue;

    const dimmed = Boolean(state.spotlight && (!state.spotlight.has(a.id) || !state.spotlight.has(b.id)));

    // Keep text upright: past vertical, flip the frame so labels never render
    // mirrored/upside down on edges pointing leftward.
    let angle = Math.atan2(dy, dx);
    if (angle > Math.PI / 2 || angle < -Math.PI / 2) angle += Math.PI;

    ctx.save();
    ctx.globalAlpha = dimmed ? DIM_ALPHA : 1;
    ctx.translate(a.x + dx / 2, a.y + dy / 2);
    ctx.rotate(angle);

    const text = edge.gmOnly ? `🔒 ${edge.label}` : edge.label;
    const textWidth = ctx.measureText(text).width;

    // Knock a plate out behind the text so the edge line does not strike
    // through it. Cheaper and crisper than a stroked text outline.
    ctx.fillStyle = plate;
    ctx.fillRect(-textWidth / 2 - 3, -EDGE_LABEL_SIZE / 2 - 1, textWidth + 6, EDGE_LABEL_SIZE + 2);

    ctx.fillStyle = ink;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Nodes                                                                      */
/* -------------------------------------------------------------------------- */

function drawNodes(
  ctx: CanvasRenderingContext2D,
  rc: RoughCanvas,
  cache: RoughCache,
  state: RenderState,
): void {
  for (const node of state.nodes) {
    const nodeState = nodeStateFor(node, state);
    const dimmed = nodeState === 'dimmed';

    ctx.save();
    if (dimmed) ctx.globalAlpha = DIM_ALPHA;
    // Cached ellipse is centred at the origin; translate is the whole transform.
    ctx.translate(node.x, node.y);

    // Allegiance ring first, so the body draws over its inner edge.
    if (node.ringColor) {
      rc.draw(cache.getRingDrawable(node, node.ringColor, nodeState));
    }
    rc.draw(cache.getNodeDrawable(node, nodeState));

    ctx.restore();
  }
}

function drawNodeLabels(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  fontHand: string,
): void {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const node of state.nodes) {
    const nodeState = nodeStateFor(node, state);
    const dimmed = nodeState === 'dimmed';

    ctx.save();
    if (dimmed) ctx.globalAlpha = DIM_ALPHA;
    ctx.translate(node.x, node.y);

    // Kalam — the handwritten face — on node labels (spec §3). White reads on
    // every fill in the palette, including the darker faction colours.
    ctx.font = `${nodeState === 'selected' ? 700 : 400} ${NODE_LABEL_SIZE}px ${fontHand}`;
    ctx.fillStyle = '#ffffff';

    const label = truncateToWidth(ctx, node.label, node.r * 1.8);
    ctx.fillText(label, 0, 1);

    // Visibility is SHOWN, not coloured (spec §4): a lock glyph rides the
    // node's shoulder instead of spending a hue channel on secrecy.
    if (node.gmOnly) {
      ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText('🔒', node.r * 0.62, -node.r * 0.58);
    }

    ctx.restore();
  }

  ctx.restore();
}

/** Ellipsize a label to fit inside its node. */
function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;

  let result = text;
  while (result.length > 1 && ctx.measureText(`${result}…`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}…`;
}

/* -------------------------------------------------------------------------- */
/* rAF coalescing                                                             */
/* -------------------------------------------------------------------------- */

export interface RenderLoop {
  /** Mark the scene stale and ensure a frame is scheduled. */
  invalidate: () => void;
  /** Cancel any pending frame. Call on unmount. */
  stop: () => void;
}

/**
 * One rAF, draining a dirty flag.
 *
 * `shouldContinue` lets the caller keep the loop alive while the simulation is
 * still warm (alpha > alphaMin) even on a frame where nothing set `dirty`. Once
 * both are false the loop stops scheduling and the callback chain ends — the
 * canvas simply holds its last painted frame until something invalidates it.
 */
export function createRenderLoop(draw: () => void, shouldContinue: () => boolean): RenderLoop {
  let dirty = false;
  let frame = 0;

  const run = () => {
    frame = 0;
    if (dirty) {
      dirty = false;
      draw();
    }
    // Re-arm only while there is a reason to.
    if (dirty || shouldContinue()) schedule();
  };

  const schedule = () => {
    if (frame === 0) frame = requestAnimationFrame(run);
  };

  return {
    invalidate: () => {
      dirty = true;
      schedule();
    },
    stop: () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      frame = 0;
      dirty = false;
    },
  };
}
