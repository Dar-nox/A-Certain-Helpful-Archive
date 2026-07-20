import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Drag-resizable, collapsible three-pane layout.
 *
 * The mockup hardcodes `grid-template-columns: 212px minmax(360px,1fr)
 * minmax(380px,42%)`. Fixed panes are the single biggest gap between the mockup
 * and something you'd actually run a four-hour session in: a GM writing prose
 * wants a wide editor, a GM watching the graph during combat wants a wide graph,
 * and neither should have to reload to get it.
 *
 * Design notes:
 * - The two OUTER panes are sized in px; the editor takes the remainder (`1fr`).
 *   Sizing the flexible middle pane instead would make both dividers fight over
 *   the same value.
 * - Widths persist to localStorage so a layout survives a refresh mid-session.
 * - Every divider is a real `role="separator"` with `tabIndex`, arrow-key
 *   resizing and Enter/Space collapse. The mockup had no keyboard story at all;
 *   a drag-only divider is unusable without a pointer.
 */

/** Which pane a divider resizes. */
export type PaneKey = 'sidebar' | 'graph';

export interface PaneConstraints {
  min: number;
  max: number;
  default: number;
}

/** Min/max are UX floors, not arbitrary: below these the pane can't do its job. */
export const PANE_CONSTRAINTS: Record<PaneKey, PaneConstraints> = {
  // Below ~160px the tree truncates every note title into uselessness.
  sidebar: { min: 160, max: 420, default: 212 },
  // Below ~300px the force layout has no room to separate clusters.
  graph: { min: 300, max: 900, default: 460 },
};

/** The editor must keep a readable measure; it never yields past this. */
const EDITOR_MIN = 320;

/** Width of the divider track itself, in px. Kept in sync with Divider styling. */
export const DIVIDER_TRACK = 6;

/** Arrow-key resize step, and the coarse step when Shift is held. */
const STEP = 16;
const STEP_LARGE = 64;

const STORAGE_KEY = 'acha:pane-layout:v1';

interface PaneLayout {
  widths: Record<PaneKey, number>;
  collapsed: Record<PaneKey, boolean>;
}

const DEFAULT_LAYOUT: PaneLayout = {
  widths: { sidebar: PANE_CONSTRAINTS.sidebar.default, graph: PANE_CONSTRAINTS.graph.default },
  collapsed: { sidebar: false, graph: false },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Read persisted layout defensively — localStorage is user-writable and may hold
 * anything (or throw outright in private-mode Safari / disabled-storage setups).
 * Any malformed field falls back to its default rather than propagating NaN into
 * a grid template.
 */
function loadLayout(): PaneLayout {
  if (typeof window === 'undefined') return DEFAULT_LAYOUT;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_LAYOUT;

    const record = parsed as Partial<{
      widths: Partial<Record<PaneKey, unknown>>;
      collapsed: Partial<Record<PaneKey, unknown>>;
    }>;

    const readWidth = (key: PaneKey): number => {
      const value = record.widths?.[key];
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return PANE_CONSTRAINTS[key].default;
      }
      return clamp(value, PANE_CONSTRAINTS[key].min, PANE_CONSTRAINTS[key].max);
    };
    const readCollapsed = (key: PaneKey): boolean => record.collapsed?.[key] === true;

    return {
      widths: { sidebar: readWidth('sidebar'), graph: readWidth('graph') },
      collapsed: { sidebar: readCollapsed('sidebar'), graph: readCollapsed('graph') },
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function saveLayout(layout: PaneLayout): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Storage full or blocked — a non-persisted layout is a fine degradation.
  }
}

export interface SeparatorProps {
  role: 'separator';
  tabIndex: 0;
  'aria-orientation': 'vertical';
  'aria-label': string;
  'aria-valuenow': number;
  'aria-valuemin': number;
  'aria-valuemax': number;
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  onDoubleClick: () => void;
}

export interface UseResizablePanesResult {
  /** Attach to the grid container — measured to enforce the editor's minimum. */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** Ready-made `grid-template-columns` value, including the 2 divider tracks. */
  gridTemplateColumns: string;
  widths: Record<PaneKey, number>;
  collapsed: Record<PaneKey, boolean>;
  /** True while a divider is being dragged (used to suppress pane transitions). */
  isDragging: boolean;
  toggleCollapse: (pane: PaneKey) => void;
  /** Spread onto a divider element to make it fully operable. */
  getSeparatorProps: (pane: PaneKey, label: string) => SeparatorProps;
}

export function useResizablePanes(): UseResizablePanesResult {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Lazy initialiser: read storage once on mount, not on every render.
  const [layout, setLayout] = useState<PaneLayout>(loadLayout);
  const [isDragging, setIsDragging] = useState(false);

  // Container width drives the editor-minimum clamp. Tracked with a
  // ResizeObserver so window resizes and devtools docking stay correct.
  const [containerWidth, setContainerWidth] = useState(0);
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setContainerWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    saveLayout(layout);
  }, [layout]);

  /**
   * Clamp a proposed width against its own bounds AND against the space the
   * *other* panes need. Without the second clamp, dragging the graph wide on a
   * narrow window would squeeze the editor to nothing.
   */
  const clampWidth = useCallback(
    (pane: PaneKey, proposed: number, current: PaneLayout): number => {
      const { min, max } = PANE_CONSTRAINTS[pane];
      const other: PaneKey = pane === 'sidebar' ? 'graph' : 'sidebar';
      const otherWidth = current.collapsed[other] ? 0 : current.widths[other];

      let ceiling = max;
      if (containerWidth > 0) {
        // Reserve the other pane, the editor minimum, and both divider tracks.
        const available = containerWidth - otherWidth - EDITOR_MIN - DIVIDER_TRACK * 2;
        ceiling = Math.min(max, Math.max(min, available));
      }
      return clamp(proposed, min, ceiling);
    },
    [containerWidth],
  );

  const setWidth = useCallback(
    (pane: PaneKey, updater: (currentWidth: number) => number) => {
      setLayout((previous) => {
        const next = clampWidth(pane, updater(previous.widths[pane]), previous);
        if (next === previous.widths[pane]) return previous;
        return { ...previous, widths: { ...previous.widths, [pane]: next } };
      });
    },
    [clampWidth],
  );

  const toggleCollapse = useCallback((pane: PaneKey) => {
    setLayout((previous) => ({
      ...previous,
      collapsed: { ...previous.collapsed, [pane]: !previous.collapsed[pane] },
    }));
  }, []);

  const handlePointerDown = useCallback(
    (pane: PaneKey) => (event: React.PointerEvent<HTMLDivElement>) => {
      // Ignore secondary buttons so a right-click never starts a drag.
      if (event.button !== 0) return;
      event.preventDefault();

      const container = containerRef.current;
      if (!container) return;

      // Pointer capture keeps events flowing to the divider even when the
      // cursor outruns it, which is exactly what happens on a fast drag.
      const target = event.currentTarget;
      target.setPointerCapture(event.pointerId);
      setIsDragging(true);

      // Dragging a divider must never collapse-toggle the pane it reveals.
      setLayout((previous) =>
        previous.collapsed[pane]
          ? { ...previous, collapsed: { ...previous.collapsed, [pane]: false } }
          : previous,
      );

      const handleMove = (moveEvent: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        // Sidebar grows rightward from the left edge; graph grows leftward from
        // the right edge.
        const proposed =
          pane === 'sidebar'
            ? moveEvent.clientX - rect.left
            : rect.right - moveEvent.clientX;
        setWidth(pane, () => proposed);
      };

      const handleUp = () => {
        setIsDragging(false);
        target.releasePointerCapture?.(event.pointerId);
        target.removeEventListener('pointermove', handleMove);
        target.removeEventListener('pointerup', handleUp);
        target.removeEventListener('pointercancel', handleUp);
      };

      target.addEventListener('pointermove', handleMove);
      target.addEventListener('pointerup', handleUp);
      target.addEventListener('pointercancel', handleUp);
    },
    [setWidth],
  );

  const handleKeyDown = useCallback(
    (pane: PaneKey) => (event: React.KeyboardEvent<HTMLDivElement>) => {
      const step = event.shiftKey ? STEP_LARGE : STEP;
      // The sidebar's leading edge and the graph's trailing edge grow in
      // opposite screen directions, so ArrowRight must mean "wider" for one and
      // "narrower" for the other — otherwise the key fights the visual model.
      const direction = pane === 'sidebar' ? 1 : -1;

      switch (event.key) {
        case 'ArrowLeft':
          event.preventDefault();
          setWidth(pane, (w) => w - step * direction);
          break;
        case 'ArrowRight':
          event.preventDefault();
          setWidth(pane, (w) => w + step * direction);
          break;
        case 'Home':
          event.preventDefault();
          setWidth(pane, () => PANE_CONSTRAINTS[pane].min);
          break;
        case 'End':
          event.preventDefault();
          setWidth(pane, () => PANE_CONSTRAINTS[pane].max);
          break;
        case 'Enter':
        case ' ':
          event.preventDefault();
          toggleCollapse(pane);
          break;
        default:
          break;
      }
    },
    [setWidth, toggleCollapse],
  );

  const getSeparatorProps = useCallback(
    (pane: PaneKey, label: string): SeparatorProps => ({
      role: 'separator',
      tabIndex: 0,
      'aria-orientation': 'vertical',
      'aria-label': label,
      // Report 0 when collapsed so assistive tech reflects what's on screen.
      'aria-valuenow': layout.collapsed[pane] ? 0 : Math.round(layout.widths[pane]),
      'aria-valuemin': 0,
      'aria-valuemax': PANE_CONSTRAINTS[pane].max,
      onPointerDown: handlePointerDown(pane),
      onKeyDown: handleKeyDown(pane),
      onDoubleClick: () => toggleCollapse(pane),
    }),
    [layout, handlePointerDown, handleKeyDown, toggleCollapse],
  );

  const sidebarTrack = layout.collapsed.sidebar ? 0 : layout.widths.sidebar;
  const graphTrack = layout.collapsed.graph ? 0 : layout.widths.graph;

  return {
    containerRef,
    gridTemplateColumns: `${sidebarTrack}px ${DIVIDER_TRACK}px minmax(0, 1fr) ${DIVIDER_TRACK}px ${graphTrack}px`,
    widths: layout.widths,
    collapsed: layout.collapsed,
    isDragging,
    toggleCollapse,
    getSeparatorProps,
  };
}

