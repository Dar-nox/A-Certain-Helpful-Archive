/**
 * WorldGraph — the public entry point for ACHA's signature graph pane.
 *
 * Owns data subscription, sizing, filtering and spotlight selection; delegates
 * all drawing and input to GraphCanvas. This is the only component outside
 * src/graph that anyone should need to import.
 */
import { useEffect, useMemo, useState } from 'react';
import { GraphCanvas, useElementSize } from './GraphCanvas';
import { neighbourSet } from './hitTest';
import type { GraphFilters, SimEdge, SimNode } from './types';
import { endpointsOf } from './types';
import { useDemoGraphData, useGraphData } from './useGraphData';

export interface WorldGraphProps {
  /** Vault to render. Ignored when `demo` is set. */
  vaultId: string;
  /** Controlled selection. Omit to let the graph manage its own. */
  selectedNodeId?: string | null;
  /** Fired on click / arrow-key move, and with null when selection clears. */
  onSelectNode?: (nodeId: string | null) => void;
  /** Fired on double-click / Enter — the host should open the note. */
  onOpenNode?: (nodeId: string) => void;
  /** Client-side view filters. Server-side visibility is enforced separately. */
  filters?: GraphFilters;
  /** Render the bundled demo world instead of subscribing to Convex. */
  demo?: boolean;
  className?: string;
}

export function WorldGraph({
  vaultId,
  selectedNodeId: controlledSelection,
  onSelectNode,
  onOpenNode,
  filters,
  demo = false,
  className,
}: WorldGraphProps) {
  const [containerRef, size] = useElementSize<HTMLDivElement>();

  // Both hooks run unconditionally — hook order must be stable. The unused one
  // is inert: the demo hook memoizes a constant, and the Convex hook returns
  // `undefined` until codegen exists.
  const live = useGraphData(vaultId, size);
  const demoData = useDemoGraphData(size);
  const data = demo ? demoData : live;

  // Uncontrolled fallback so the component is useful without a parent store.
  const [ownSelection, setOwnSelection] = useState<string | null>(null);
  const isControlled = controlledSelection !== undefined;
  const selectedNodeId = isControlled ? controlledSelection : ownSelection;

  const handleSelect = (nodeId: string | null) => {
    if (!isControlled) setOwnSelection(nodeId);
    onSelectNode?.(nodeId);
  };

  /* --- filtering -------------------------------------------------------- */

  /*
   * Filters produce NEW arrays, which would normally break the identity that
   * useSimulation relies on. That is fine here precisely because the filtered
   * arrays still contain the SAME SimNode OBJECTS — d3 keeps their positions
   * because the objects, not the arrays, carry x/y/vx/vy. Never map/spread the
   * nodes into new objects at this layer.
   */
  const { nodes, edges } = useMemo(() => {
    if (!filters) return { nodes: data.nodes, edges: data.edges };

    const typeFilter = filters.types;
    const statusFilter = filters.edgeStatuses;

    let visibleNodes: SimNode[] = data.nodes;
    if (typeFilter || filters.hideGmOnly) {
      visibleNodes = data.nodes.filter(
        (n) =>
          (!typeFilter || typeFilter.includes(n.type)) && (!filters.hideGmOnly || !n.gmOnly),
      );
    }

    const visibleIds = new Set(visibleNodes.map((n) => n.id));

    const visibleEdges: SimEdge[] = data.edges.filter((edge) => {
      if (statusFilter && !statusFilter.includes(edge.status)) return false;
      if (filters.hideGmOnly && edge.gmOnly) return false;

      // Drop edges whose endpoints were filtered out, or the link force will
      // pull against nodes that are not in the simulation.
      const ends = endpointsOf(edge);
      if (!ends) return false;
      return visibleIds.has(ends[0].id) && visibleIds.has(ends[1].id);
    });

    return { nodes: visibleNodes, edges: visibleEdges };
    // `data.dataVersion` looks redundant to the exhaustive-deps rule and is not.
    // The reconciler MUTATES surviving SimNodes in place (so d3 keeps their
    // x/y/vx/vy), which means `data.nodes` can keep the same array identity
    // while its contents change. dataVersion is the only reliable signal that
    // the snapshot moved. Dropping it here would make this memo go stale on any
    // update that neither adds nor removes a node — e.g. a title edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.nodes, data.edges, data.dataVersion, filters]);

  // Filtering changes membership, so the simulation must rebind.
  const filterVersion = useMemo(
    () => `${nodes.length}:${edges.length}`,
    [nodes.length, edges.length],
  );
  const [dataVersion, setDataVersion] = useState(0);
  useEffect(() => {
    setDataVersion((v) => v + 1);
  }, [data.dataVersion, filterVersion]);

  /* --- spotlight -------------------------------------------------------- */

  /*
   * Precomputed once per selection change, not per frame. `dimmed` is baked
   * into the rough cache key, so each node's dimmed sketch is generated once
   * and reused for as long as the spotlight holds.
   */
  const spotlight = useMemo(
    () => (selectedNodeId ? neighbourSet(edges, selectedNodeId) : null),
    [edges, selectedNodeId],
  );

  return (
    <div ref={containerRef} className={className} style={{ position: 'relative', minHeight: 0 }}>
      {size.width > 0 && size.height > 0 && (
        <GraphCanvas
          nodes={nodes}
          edges={edges}
          dataVersion={dataVersion}
          width={size.width}
          height={size.height}
          selectedNodeId={selectedNodeId}
          spotlight={spotlight}
          onSelectNode={handleSelect}
          onOpenNode={onOpenNode}
        />
      )}
    </div>
  );
}
