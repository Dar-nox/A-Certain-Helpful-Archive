/**
 * The canvas host: sizing, input, and the render loop.
 *
 * This component is deliberately "dumb" — it owns no graph data. It receives
 * the live sim arrays, draws them, and reports interactions upward. All the
 * per-frame state (hover, drag, the rough cache, the loop) lives in refs, so
 * moving a node never re-renders React.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import rough from 'roughjs';
import type { RoughCanvas } from 'roughjs/bin/canvas';
import { pickNode } from './hitTest';
import { createRenderLoop, drawFrame, type RenderLoop } from './render';
import { RoughCache } from './roughCache';
import type { RenderState, SimEdge, SimNode } from './types';
import { ALPHA_MIN, useSimulation } from './useSimulation';

/** Device pixel ratio is capped: beyond 2x the extra pixels are invisible and
 *  the fill cost is quadratic. A 3x phone would render 9x the area for nothing. */
const MAX_DPR = 2;

/** ResizeObserver debounce. Dragging a pane divider fires continuously. */
const RESIZE_DEBOUNCE_MS = 100;

/**
 * Hover wobble cadence (spec §5). Re-seeding at 60fps does NOT read as
 * "hand-drawn" — it reads as television static, because the eye integrates
 * rapid random change into noise. ~9 redraws/second is slow enough that each
 * new outline registers as a distinct deliberate stroke.
 */
const WOBBLE_INTERVAL_MS = 110;

/** A pointer sequence shorter and stiller than this counts as a click. */
const CLICK_MAX_MS = 200;
const CLICK_MAX_DISTANCE = 4;

/* -------------------------------------------------------------------------- */
/* Element size                                                               */
/* -------------------------------------------------------------------------- */

export interface Size {
  width: number;
  height: number;
}

/** Debounced ResizeObserver over an element, in CSS pixels. */
export function useElementSize<T extends HTMLElement>(): [
  React.RefObject<T | null>,
  Size,
] {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    let timer: number | undefined;

    const apply = (width: number, height: number) => {
      setSize((prev) =>
        // Guard on value, not identity: an unchanged size must not re-render.
        Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5
          ? prev
          : { width, height },
      );
    };

    // Measure immediately so the first paint is correctly sized.
    const initial = element.getBoundingClientRect();
    apply(initial.width, initial.height);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;

      window.clearTimeout(timer);
      timer = window.setTimeout(() => apply(width, height), RESIZE_DEBOUNCE_MS);
    });

    observer.observe(element);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  return [ref, size];
}

/* -------------------------------------------------------------------------- */
/* Component                                                                  */
/* -------------------------------------------------------------------------- */

export interface GraphCanvasProps {
  nodes: SimNode[];
  edges: SimEdge[];
  dataVersion: number;
  width: number;
  height: number;
  selectedNodeId: string | null;
  /** Ids in the spotlight, or null for "no spotlight". */
  spotlight: Set<string> | null;
  onSelectNode?: (nodeId: string | null) => void;
  onOpenNode?: (nodeId: string) => void;
}

export function GraphCanvas({
  nodes,
  edges,
  dataVersion,
  width,
  height,
  selectedNodeId,
  spotlight,
  onSelectNode,
  onOpenNode,
}: GraphCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const roughRef = useRef<RoughCanvas | null>(null);
  const loopRef = useRef<RenderLoop | null>(null);

  const cacheRef = useRef<RoughCache | null>(null);
  cacheRef.current ??= new RoughCache();
  const cache = cacheRef.current;

  // Interaction state lives in refs — none of it should trigger a React render.
  const hoveredIdRef = useRef<string | null>(null);
  const wobbleTimerRef = useRef<number | undefined>(undefined);
  const dragRef = useRef<{
    node: SimNode;
    pointerId: number;
    startedAt: number;
    startX: number;
    startY: number;
    moved: number;
  } | null>(null);

  // Mirror props the draw path reads, so the draw closure never goes stale.
  const sceneRef = useRef({ nodes, edges, width, height, selectedNodeId, spotlight });
  sceneRef.current = { nodes, edges, width, height, selectedNodeId, spotlight };

  /* --- draw ------------------------------------------------------------- */

  const draw = useCallback(() => {
    const ctx = ctxRef.current;
    const rc = roughRef.current;
    if (!ctx || !rc) return;

    const scene = sceneRef.current;
    const state: RenderState = {
      nodes: scene.nodes,
      edges: scene.edges,
      width: scene.width,
      height: scene.height,
      selectedNodeId: scene.selectedNodeId,
      hoveredNodeId: hoveredIdRef.current,
      spotlight: scene.spotlight,
    };
    drawFrame(ctx, rc, cache, state);
  }, [cache]);

  /* --- simulation ------------------------------------------------------- */

  const sim = useSimulation({
    nodes,
    edges,
    dataVersion,
    width,
    height,
    // The tick handler does the minimum possible work: mark dirty. The rAF
    // decides when (and whether) that becomes a paint.
    onTick: useCallback(() => loopRef.current?.invalidate(), []),
  });

  const simRef = useRef(sim);
  simRef.current = sim;

  /* --- canvas setup + DPR ---------------------------------------------- */

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    // Backing store in device px...
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    // ...presented at CSS size.
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // setTransform (not scale) so repeated resizes don't compound the scale.
    // Everything downstream then draws in plain CSS pixels.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctxRef.current = ctx;
    roughRef.current = rough.canvas(canvas);

    // Resizing invalidates every cached sketch's rasterization context.
    loopRef.current?.invalidate();
  }, [width, height]);

  /* --- render loop ------------------------------------------------------ */

  useEffect(() => {
    const loop = createRenderLoop(draw, () => {
      const simulation = simRef.current.simulation;
      // Keep animating while the layout is still cooling; stop once settled.
      return simulation ? simulation.alpha() > ALPHA_MIN : false;
    });
    loopRef.current = loop;
    loop.invalidate();

    return () => {
      loop.stop();
      loopRef.current = null;
    };
  }, [draw]);

  // Anything that changes appearance without moving a node still needs a frame.
  useEffect(() => {
    loopRef.current?.invalidate();
  }, [selectedNodeId, spotlight, dataVersion]);

  /* --- hover wobble ----------------------------------------------------- */

  const stopWobble = useCallback(() => {
    if (wobbleTimerRef.current !== undefined) {
      window.clearInterval(wobbleTimerRef.current);
      wobbleTimerRef.current = undefined;
    }
  }, []);

  const setHovered = useCallback(
    (node: SimNode | null) => {
      const nextId = node?.id ?? null;
      if (nextId === hoveredIdRef.current) return;

      stopWobble();
      hoveredIdRef.current = nextId;

      const canvas = canvasRef.current;
      if (canvas) canvas.style.cursor = node ? 'grab' : 'default';

      if (node) {
        wobbleTimerRef.current = window.setInterval(() => {
          // Bump the seed and drop the cached sketches for this node only, so
          // rough regenerates its outline with a fresh wobble on the next frame.
          node.seed = (node.seed + 1) % 0x7fffffff;
          cache.invalidateNode(node.id);
          loopRef.current?.invalidate();
        }, WOBBLE_INTERVAL_MS);
      }

      loopRef.current?.invalidate();
    },
    [cache, stopWobble],
  );

  useEffect(() => stopWobble, [stopWobble]);

  /* --- pointer ---------------------------------------------------------- */

  const toLocal = useCallback((event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }, []);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const { x, y } = toLocal(event);
      const node = pickNode(sceneRef.current.nodes, x, y);

      // Capture on the CANVAS, not window. The mockup attached move/up handlers
      // to window on every drag; in a three-pane layout those fire for pointer
      // activity over the editor and file tree too, and a missed cleanup leaks
      // a listener per drag. Pointer capture routes events here until release,
      // automatically, including when the pointer leaves the element.
      event.currentTarget.setPointerCapture(event.pointerId);

      if (!node) {
        // Click on empty canvas clears the spotlight.
        dragRef.current = null;
        onSelectNode?.(null);
        return;
      }

      dragRef.current = {
        node,
        pointerId: event.pointerId,
        startedAt: performance.now(),
        startX: x,
        startY: y,
        moved: 0,
      };

      simRef.current.startDrag(node);
      const canvas = canvasRef.current;
      if (canvas) canvas.style.cursor = 'grabbing';
    },
    [onSelectNode, toLocal],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const { x, y } = toLocal(event);
      const drag = dragRef.current;

      if (drag && drag.pointerId === event.pointerId) {
        drag.moved = Math.max(drag.moved, Math.hypot(x - drag.startX, y - drag.startY));
        simRef.current.dragTo(drag.node, x, y);
        loopRef.current?.invalidate();
        return;
      }

      // Not dragging: hover tracking only. setHovered no-ops when unchanged, so
      // this is cheap even though pointermove fires constantly.
      setHovered(pickNode(sceneRef.current.nodes, x, y));
    },
    [setHovered, toLocal],
  );

  const endPointer = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      dragRef.current = null;

      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }

      // Unpin so the node rejoins the simulation.
      simRef.current.endDrag(drag.node);

      const canvas = canvasRef.current;
      if (canvas) canvas.style.cursor = hoveredIdRef.current ? 'grab' : 'default';

      // Short + still = a click, not a drag. Distinguishing them here (rather
      // than with a separate onClick) avoids selecting a node every time the
      // user finishes repositioning one.
      const elapsed = performance.now() - drag.startedAt;
      if (elapsed <= CLICK_MAX_MS && drag.moved <= CLICK_MAX_DISTANCE) {
        onSelectNode?.(drag.node.id);
      }

      loopRef.current?.invalidate();
    },
    [onSelectNode],
  );

  /* --- keyboard --------------------------------------------------------- */

  /**
   * The mockup has no keyboard story whatsoever — the graph is mouse-only and
   * invisible to assistive tech. At minimum the canvas is focusable, announces
   * itself, and lets arrow keys walk the nodes with Enter to open.
   */
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLCanvasElement>) => {
      const list = sceneRef.current.nodes;
      if (list.length === 0) return;

      const currentIndex = list.findIndex((n) => n.id === sceneRef.current.selectedNodeId);

      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowDown': {
          event.preventDefault();
          const next = list[(currentIndex + 1 + list.length) % list.length];
          if (next) onSelectNode?.(next.id);
          break;
        }
        case 'ArrowLeft':
        case 'ArrowUp': {
          event.preventDefault();
          const prevIndex = currentIndex <= 0 ? list.length - 1 : currentIndex - 1;
          const prev = list[prevIndex];
          if (prev) onSelectNode?.(prev.id);
          break;
        }
        case 'Enter':
        case ' ': {
          if (currentIndex >= 0) {
            event.preventDefault();
            const node = list[currentIndex];
            if (node) onOpenNode?.(node.id);
          }
          break;
        }
        case 'Escape': {
          onSelectNode?.(null);
          break;
        }
        default:
          break;
      }
    },
    [onOpenNode, onSelectNode],
  );

  const selectedLabel = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId)?.label ?? null,
    [nodes, selectedNodeId],
  );

  return (
    <canvas
      ref={canvasRef}
      // touch-action:none is required for pointer-drag on touch devices —
      // without it the browser claims the gesture for scrolling (spec §5).
      style={{ touchAction: 'none', display: 'block' }}
      tabIndex={0}
      role="application"
      aria-label={
        selectedLabel
          ? `World graph, ${nodes.length} nodes. Selected: ${selectedLabel}. Arrow keys to move between nodes, Enter to open.`
          : `World graph, ${nodes.length} nodes. Arrow keys to move between nodes, Enter to open.`
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onPointerLeave={() => setHovered(null)}
      onKeyDown={handleKeyDown}
      onDoubleClick={() => {
        if (selectedNodeId) onOpenNode?.(selectedNodeId);
      }}
    />
  );
}
