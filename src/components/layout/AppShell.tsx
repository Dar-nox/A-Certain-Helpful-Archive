import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useResizablePanes, type PaneKey } from '@/hooks/useResizablePanes';

export interface AppShellProps {
  /** Left pane — the file tree. */
  sidebar: ReactNode;
  /** Centre pane — the note editor. Always visible; it is never collapsible. */
  editor: ReactNode;
  /** Right pane — the world graph and its floating overlays. */
  graph: ReactNode;
}

/**
 * The Obsidian-style three-pane body beneath the top bar.
 *
 * Improvement over the mockup: both dividers drag-resize, double-click or
 * Enter/Space to collapse, and the layout persists across reloads. See
 * `useResizablePanes` for the constraints and the reasoning.
 */
export function AppShell({ sidebar, editor, graph }: AppShellProps) {
  const { containerRef, gridTemplateColumns, collapsed, isDragging, getSeparatorProps } =
    useResizablePanes();

  return (
    <div
      ref={containerRef}
      className="grid h-[calc(100vh-var(--spacing-topbar))] overflow-hidden"
      style={{ gridTemplateColumns }}
    >
      <aside
        aria-label="Archive"
        hidden={collapsed.sidebar}
        // No border-r here: the Divider owns the dashed seam. Giving the pane a
        // border too would draw two parallel dashed rules 6px apart.
        className={cn('overflow-auto bg-panel p-3.5', collapsed.sidebar && 'hidden')}
      >
        {sidebar}
      </aside>

      <Divider
        pane="sidebar"
        label="Resize archive sidebar"
        collapsed={collapsed.sidebar}
        isDragging={isDragging}
        getSeparatorProps={getSeparatorProps}
      />

      {/* min-w-0 lets the editor actually shrink inside the grid track rather
          than forcing the whole row wider than the viewport. */}
      <main aria-label="Note editor" className="min-w-0 overflow-auto px-[30px] py-6">
        {editor}
      </main>

      <Divider
        pane="graph"
        label="Resize graph pane"
        collapsed={collapsed.graph}
        isDragging={isDragging}
        getSeparatorProps={getSeparatorProps}
      />

      <section
        aria-label="World graph"
        hidden={collapsed.graph}
        className={cn('relative overflow-hidden', collapsed.graph && 'hidden')}
      >
        {graph}
      </section>
    </div>
  );
}

interface DividerProps {
  pane: PaneKey;
  label: string;
  collapsed: boolean;
  isDragging: boolean;
  getSeparatorProps: ReturnType<typeof useResizablePanes>['getSeparatorProps'];
}

/**
 * A draggable, keyboard-operable pane divider.
 *
 * The hit target is the full 6px track, but the visible rule is a 2px dashed
 * line drawn by a child — a 2px drag target would be miserable to grab.
 */
function Divider({ pane, label, collapsed, isDragging, getSeparatorProps }: DividerProps) {
  return (
    <div
      {...getSeparatorProps(pane, label)}
      title={`${label} (drag, or arrow keys; double-click to ${collapsed ? 'expand' : 'collapse'})`}
      className={cn(
        'group relative z-10 cursor-col-resize touch-none select-none',
        // Widen the effective grab area beyond the track without changing layout.
        'after:absolute after:inset-y-0 after:-left-1 after:-right-1 after:content-[""]',
        isDragging && 'bg-warn/20',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-y-0 left-1/2 w-0 -translate-x-1/2',
          'border-l-2 border-dashed border-border',
          'group-hover:border-warn group-focus-visible:border-warn',
        )}
      />
    </div>
  );
}
