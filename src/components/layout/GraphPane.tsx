import { WorldGraph } from '@/graph';
import { Legend } from '@/components/overlays/Legend';
import { AiStickyNote } from '@/components/overlays/AiStickyNote';
import { InitiativeTracker } from '@/components/overlays/InitiativeTracker';
import { GraphHint } from '@/components/overlays/GraphHint';
import type { ViewMode } from '@/components/layout/TopBar';
import {
  demoActiveCombatantId,
  demoInitiative,
  demoSessionTitle,
  demoSuggestions,
  type AiMode,
  type DemoSuggestion,
} from '@/lib/demoData';

export interface GraphPaneProps {
  vaultId: string;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  /** Open a node in the editor (graph double-click / Enter). */
  onOpenNode?: (nodeId: string) => void;
  /** Render the graph's bundled demo world instead of subscribing to Convex. */
  demo?: boolean;
  /** Current GM/Player preview mode — overlays redact gm_only rows in player. */
  mode: ViewMode;
  aiMode: AiMode;
  onAiModeChange: (mode: AiMode) => void;
  onAcceptSuggestions?: (suggestions: DemoSuggestion[]) => void;
  onRejectSuggestions?: (suggestions: DemoSuggestion[]) => void;
}

/**
 * The right pane: the live world graph, with the floating panels layered over
 * it.
 *
 * The overlays are `position: absolute` children of this pane — per spec §3 they
 * sit *on* the canvas rather than stacking in a column beside it, so the graph
 * keeps the full width of the pane.
 *
 * The dashed left seam is drawn by AppShell's resize Divider, not here, so the
 * two don't render as parallel dashed rules.
 */
export function GraphPane({
  vaultId,
  selectedNodeId,
  onSelectNode,
  onOpenNode,
  demo = true,
  mode,
  aiMode,
  onAiModeChange,
  onAcceptSuggestions,
  onRejectSuggestions,
}: GraphPaneProps) {
  return (
    <div className="relative h-full w-full overflow-hidden bg-panel-alt">
      {/*
        INTEGRATION POINT: `WorldGraph` is owned by the graph agent (src/graph/).
        Contract: { vaultId, selectedNodeId?, onSelectNode?, onOpenNode?,
        filters?, className? }. It renders the rough.js force layout and owns all
        canvas interaction; this pane only positions it and the overlays.
      */}
      <WorldGraph
        vaultId={vaultId}
        // Pass null through rather than undefined: undefined would make the
        // graph uncontrolled, so clearing the selection here wouldn't stick.
        selectedNodeId={selectedNodeId}
        onSelectNode={onSelectNode}
        onOpenNode={onOpenNode}
        // Renders the bundled demo world instead of subscribing to Convex.
        // Flip this off once convex/_generated exists and the vault has data.
        demo={demo}
        className="size-full"
      />

      <Legend className="absolute left-3 top-3" />

      <AiStickyNote
        className="absolute right-4 top-3.5"
        suggestions={demoSuggestions}
        mode={aiMode}
        onModeChange={onAiModeChange}
        onAccept={() => onAcceptSuggestions?.(demoSuggestions)}
        onReject={() => onRejectSuggestions?.(demoSuggestions)}
      />

      <InitiativeTracker
        className="absolute bottom-4 left-4"
        sessionTitle={demoSessionTitle}
        combatants={demoInitiative}
        activeCombatantId={demoActiveCombatantId}
        mode={mode}
      />

      <GraphHint className="absolute bottom-3.5 right-[18px]" />
    </div>
  );
}
