import { useState } from 'react';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { AppShell } from '@/components/layout/AppShell';
import { TopBar, type ViewMode } from '@/components/layout/TopBar';
import { Sidebar } from '@/components/layout/Sidebar';
import { EditorPane } from '@/components/layout/EditorPane';
import { GraphPane } from '@/components/layout/GraphPane';
import {
  DEMO_VAULT_ID,
  demoFolderOrder,
  demoNodes,
  demoPeers,
  demoTabGroups,
  type AiMode,
} from '@/lib/demoData';

/**
 * Application root.
 *
 * Deliberately runs on `demoData` rather than Convex: the shell must render
 * standalone so the layout, overlays and styling can be built and reviewed
 * before the backend exists. Swapping `demoNodes` for a `useQuery` is the only
 * change needed here once the schema lands.
 */
export function App() {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('luka');
  const [mode, setMode] = useState<ViewMode>('gm');
  const [aiMode, setAiMode] = useState<AiMode>('organizer');

  // In player preview, gm_only notes drop out of the tree entirely — mirroring
  // what the server would actually have sent a player.
  const visibleNodes =
    mode === 'player' ? demoNodes.filter((node) => node.visibility === 'shared') : demoNodes;

  const selectedNode =
    visibleNodes.find((node) => node.id === selectedNodeId) ?? visibleNodes[0];

  return (
    <TooltipProvider delayDuration={300}>
      <div className="bg-ruled flex h-full flex-col">
        <TopBar
          tabGroups={demoTabGroups}
          peers={demoPeers}
          mode={mode}
          onModeChange={setMode}
        />
        <AppShell
          sidebar={
            <Sidebar
              nodes={visibleNodes}
              folderOrder={demoFolderOrder}
              selectedNodeId={selectedNode?.id ?? null}
              onSelectNode={setSelectedNodeId}
            />
          }
          editor={selectedNode ? <EditorPane note={selectedNode} mode={mode} /> : null}
          graph={
            <GraphPane
              vaultId={DEMO_VAULT_ID}
              selectedNodeId={selectedNode?.id ?? null}
              onSelectNode={setSelectedNodeId}
              mode={mode}
              aiMode={aiMode}
              onAiModeChange={setAiMode}
            />
          }
        />
      </div>
    </TooltipProvider>
  );
}
