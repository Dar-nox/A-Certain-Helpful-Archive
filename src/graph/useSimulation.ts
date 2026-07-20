/**
 * d3-force simulation lifecycle.
 *
 * ---------------------------------------------------------------------------
 * WHY EVERYTHING LIVES IN REFS
 * ---------------------------------------------------------------------------
 * The simulation ticks up to 60x/second. If any of that state lived in
 * useState, React would re-render the whole graph subtree 60x/second and the
 * app would be unusable. So: the simulation, its node/edge arrays, and the
 * dirty flag are all refs. The hook returns imperative handles. React renders
 * this component when the *data* changes, never when a node *moves*.
 *
 * Force constants are translated from the mockup's hand-rolled loop
 * (acha-ui-mockup.html lines 281-361), with three deliberate corrections
 * called out inline: link strength, damping, and alpha decay.
 */
import { useEffect, useRef } from 'react';
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
} from 'd3-force';
import type { SimEdge, SimNode } from './types';

/* -------------------------------------------------------------------------- */
/* Tuning constants                                                           */
/* -------------------------------------------------------------------------- */

const CHARGE_STRENGTH = -1400;
const CHARGE_DISTANCE_MAX = 520;
const CHARGE_THETA = 0.9;

const LINK_DISTANCE = 118; // straight from the mockup — it reads well.

/**
 * Centring gravity. The mockup used 0.0012 applied to velocity every frame with
 * no alpha scaling; d3 scales by alpha, so 0.024 is the equivalent pull once
 * you account for that.
 */
const CENTER_STRENGTH = 0.024;

const COLLIDE_PADDING = 6;
const COLLIDE_ITERATIONS = 2;

/**
 * The mockup multiplied velocity by 0.86 each frame — i.e. velocityDecay 0.14,
 * which is badly under-damped: nodes overshoot and oscillate around their rest
 * position for a long time. 0.25 settles without looking sluggish, and "calm,
 * not jittery" is an explicit requirement (spec §5).
 */
const VELOCITY_DECAY = 0.25;

/** d3 defaults; spelled out because SETTLING is the whole point (see below). */
const ALPHA_DECAY = 0.0228;
const ALPHA_MIN = 0.001;

/** Alpha held while dragging so the neighbourhood stays responsive. */
const DRAG_ALPHA_TARGET = 0.05;

/** Alpha kick when the data changes — enough to rearrange, not to explode. */
const DATA_CHANGE_ALPHA = 0.4;

/** Keep nodes this far inside the edges of the canvas. */
const VIEWPORT_MARGIN = 4;

/** Ticks run synchronously for the reduced-motion path. */
const REDUCED_MOTION_TICKS = 300;

/* -------------------------------------------------------------------------- */
/* Custom force: clamp to viewport                                            */
/* -------------------------------------------------------------------------- */

/**
 * Hard-clamps every node inside the canvas. The mockup did this inline in its
 * loop; as a d3 force it composes properly and runs after the positional
 * forces each tick.
 *
 * Note this zeroes the velocity component that pushed the node out of bounds —
 * without that, a node pinned against an edge keeps accumulating velocity and
 * springs away violently the moment the wall stops applying.
 */
function clampToViewport(getSize: () => { width: number; height: number }) {
  let nodes: SimNode[] = [];

  const force = () => {
    const { width, height } = getSize();
    if (width <= 0 || height <= 0) return;

    for (const node of nodes) {
      const margin = node.r + VIEWPORT_MARGIN;
      const maxX = Math.max(margin, width - margin);
      const maxY = Math.max(margin, height - margin);

      if (node.x < margin) {
        node.x = margin;
        if (node.vx < 0) node.vx = 0;
      } else if (node.x > maxX) {
        node.x = maxX;
        if (node.vx > 0) node.vx = 0;
      }

      if (node.y < margin) {
        node.y = margin;
        if (node.vy < 0) node.vy = 0;
      } else if (node.y > maxY) {
        node.y = maxY;
        if (node.vy > 0) node.vy = 0;
      }
    }
  };

  force.initialize = (n: SimNode[]) => {
    nodes = n;
  };

  return force;
}

/** True if the user asked the OS to reduce motion. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/* -------------------------------------------------------------------------- */
/* Hook                                                                       */
/* -------------------------------------------------------------------------- */

export interface UseSimulationArgs {
  /** Live, mutable arrays owned by useGraphData. Identity is stable. */
  nodes: SimNode[];
  edges: SimEdge[];
  /** Bumped by useGraphData whenever membership changed (not on every tick). */
  dataVersion: number;
  width: number;
  height: number;
  /** Called on every tick. MUST NOT set React state — just flip a dirty flag. */
  onTick: () => void;
}

export interface SimulationHandle {
  simulation: Simulation<SimNode, SimEdge> | null;
  /** Pin a node under the pointer and hold the sim warm. */
  startDrag: (node: SimNode) => void;
  dragTo: (node: SimNode, x: number, y: number) => void;
  endDrag: (node: SimNode) => void;
  /** Nudge the layout (data change, resize). */
  reheat: (alpha?: number) => void;
  /** True when motion is suppressed; the renderer skips its rAF loop. */
  reducedMotion: boolean;
}

export function useSimulation({
  nodes,
  edges,
  dataVersion,
  width,
  height,
  onTick,
}: UseSimulationArgs): SimulationHandle {
  const simRef = useRef<Simulation<SimNode, SimEdge> | null>(null);

  // Size is read by the centring + clamp forces every tick. Keeping it in a ref
  // means a resize does not require tearing down and rebuilding the simulation.
  const sizeRef = useRef({ width, height });
  sizeRef.current = { width, height };

  // Latest callback without making it a dependency of the setup effect.
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  const reducedMotion = prefersReducedMotion();
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  /* --- create once --- */
  useEffect(() => {
    const sim = forceSimulation<SimNode, SimEdge>()
      .force(
        'charge',
        forceManyBody<SimNode>()
          .strength(CHARGE_STRENGTH)
          .distanceMax(CHARGE_DISTANCE_MAX)
          .theta(CHARGE_THETA),
      )
      .force(
        'link',
        forceLink<SimNode, SimEdge>()
          .id((d) => d.id)
          .distance(LINK_DISTANCE),
        // NOTE: no .strength() call — d3's default is 1/min(degree(a), degree(b)),
        // which softens springs on high-degree nodes. The mockup's flat 0.012 has
        // no such normalization, so a hub like "Luka" with six edges receives six
        // full-strength pulls and catapults across the canvas. Keep the default.
      )
      .force('x', forceX<SimNode>(() => sizeRef.current.width / 2).strength(CENTER_STRENGTH))
      .force('y', forceY<SimNode>(() => sizeRef.current.height / 2).strength(CENTER_STRENGTH))
      .force(
        'collide',
        forceCollide<SimNode>()
          .radius((d) => d.r + COLLIDE_PADDING)
          .iterations(COLLIDE_ITERATIONS),
      )
      .force('clamp', clampToViewport(() => sizeRef.current))
      .velocityDecay(VELOCITY_DECAY)
      .alphaDecay(ALPHA_DECAY)
      .alphaMin(ALPHA_MIN);

    // The mockup's rAF loop calls itself unconditionally, forever, at full
    // strength — a 4-hour session would spin the CPU the entire time for a
    // layout that stopped visibly moving in the first two seconds. alphaDecay +
    // alphaMin let d3 stop on its own, and our render loop exits with it.
    sim.on('tick', () => onTickRef.current());

    simRef.current = sim;
    return () => {
      sim.on('tick', null);
      sim.stop();
      simRef.current = null;
    };
  }, []);

  /* --- rebind data when membership changes --- */
  useEffect(() => {
    const sim = simRef.current;
    if (!sim) return;

    sim.nodes(nodes);
    const link = sim.force<ReturnType<typeof forceLink<SimNode, SimEdge>>>('link');
    if (link) link.links(edges);

    if (reducedMotionRef.current) {
      // Reduced motion: converge synchronously, paint once, never animate.
      // sim.tick() advances the model WITHOUT firing 'tick' listeners, so this
      // costs one repaint total rather than 300.
      sim.alpha(1).stop();
      sim.tick(REDUCED_MOTION_TICKS);
      onTickRef.current();
    } else {
      sim.alpha(DATA_CHANGE_ALPHA).restart();
    }
    // `nodes`/`edges` are stable mutable arrays; dataVersion is the real trigger.
  }, [dataVersion, nodes, edges]);

  /* --- resize: nudge so centring forces re-settle around the new midpoint --- */
  useEffect(() => {
    const sim = simRef.current;
    if (!sim || width <= 0 || height <= 0) return;

    if (reducedMotionRef.current) {
      sim.alpha(0.2).stop();
      sim.tick(60);
      onTickRef.current();
    } else {
      sim.alpha(Math.max(sim.alpha(), 0.15)).restart();
    }
  }, [width, height]);

  const handleRef = useRef<SimulationHandle>({
    simulation: null,
    startDrag: () => {},
    dragTo: () => {},
    endDrag: () => {},
    reheat: () => {},
    reducedMotion,
  });

  handleRef.current = {
    simulation: simRef.current,
    reducedMotion,

    startDrag: (node) => {
      const sim = simRef.current;
      node.fx = node.x;
      node.fy = node.y;
      if (sim && !reducedMotionRef.current) sim.alphaTarget(DRAG_ALPHA_TARGET).restart();
    },

    dragTo: (node, x, y) => {
      node.fx = x;
      node.fy = y;
      // Under reduced motion nothing is animating, so step the model manually
      // and repaint — otherwise dragging would appear to do nothing.
      if (reducedMotionRef.current) {
        const sim = simRef.current;
        if (sim) {
          sim.tick(1);
          onTickRef.current();
        }
      }
    },

    endDrag: (node) => {
      const sim = simRef.current;
      // Unpin: the node rejoins the simulation rather than staying frozen.
      node.fx = null;
      node.fy = null;
      if (sim && !reducedMotionRef.current) sim.alphaTarget(0);
    },

    reheat: (alpha = DATA_CHANGE_ALPHA) => {
      const sim = simRef.current;
      if (!sim) return;
      if (reducedMotionRef.current) {
        sim.alpha(alpha).stop();
        sim.tick(REDUCED_MOTION_TICKS);
        onTickRef.current();
      } else {
        sim.alpha(alpha).restart();
      }
    },
  };

  return handleRef.current;
}

export { ALPHA_MIN };
