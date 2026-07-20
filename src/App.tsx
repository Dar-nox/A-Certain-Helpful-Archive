import { useState } from 'react';
import { Authenticated, AuthLoading, Unauthenticated } from 'convex/react';
import { SignInForm } from '@/components/auth/SignInForm';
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
 * Gates the workspace behind auth, but only when a deployment is actually
 * configured. Without one, `ConvexProvider` still supplies auth state — it is
 * simply always "unauthenticated" — so an unconditional gate would strand the
 * offline demo shell on a sign-in form it could never get past. Branching on
 * the same signal `main.tsx` uses keeps that path working.
 */
export function App() {
  if (!import.meta.env.VITE_CONVEX_URL) return <Workspace />;

  return (
    <>
      <AuthLoading>
        <div className="bg-ruled font-hand text-text-dim flex h-full items-center justify-center">
          Opening the archive…
        </div>
      </AuthLoading>
      <Authenticated>
        <Workspace />
      </Authenticated>
      <Unauthenticated>
        <SignInForm />
      </Unauthenticated>
    </>
  );
}

/**
 * The three-pane workspace.
 *
 * Still runs on `demoData` rather than Convex — migrating it to `useQuery` is
 * separate work. The seam is already cut in `src/graph/useGraphData.ts`.
 */
function Workspace() {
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
