import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { nodeColor, type DemoNode } from '@/lib/demoData';

export interface SidebarProps {
  nodes: DemoNode[];
  /** Folder display order. Folders absent from this list are appended A-Z. */
  folderOrder: string[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onNewNote?: () => void;
}

/**
 * The archive file tree, grouped by `folderPath`.
 *
 * Marked up as a real `role="tree"`, unlike the mockup's flat list of styled
 * <li>s: folders are groups, notes are `treeitem`s carrying selection state, and
 * arrow keys move between them via native focus order.
 */
export function Sidebar({
  nodes,
  folderOrder,
  selectedNodeId,
  onSelectNode,
  onNewNote,
}: SidebarProps) {
  // Group once per data change rather than on every render.
  const folders = useMemo(() => {
    const grouped = new Map<string, DemoNode[]>();
    for (const node of nodes) {
      const existing = grouped.get(node.folderPath);
      if (existing) existing.push(node);
      else grouped.set(node.folderPath, [node]);
    }
    const ordered = [...grouped.entries()].sort(([a], [b]) => {
      const indexA = folderOrder.indexOf(a);
      const indexB = folderOrder.indexOf(b);
      // Unlisted folders sort after listed ones, then alphabetically.
      if (indexA === -1 && indexB === -1) return a.localeCompare(b);
      if (indexA === -1) return 1;
      if (indexB === -1) return -1;
      return indexA - indexB;
    });
    return ordered;
  }, [nodes, folderOrder]);

  return (
    <nav className="flex h-full flex-col">
      <p className="rotate-jot-1 mb-2 mt-0 font-hand text-[15px] font-bold text-text-dim">
        Archive
      </p>

      <ul role="tree" aria-label="Archive notes" className="m-0 list-none p-0 text-[13.5px]">
        {folders.map(([folderPath, folderNodes]) => (
          <li key={folderPath} role="none">
            {/* Folders are static groups for now — collapsing is a later feature,
                so this is a label rather than a fake disclosure button. */}
            <p
              className="mb-[3px] mt-2.5 font-hand font-bold"
              id={`folder-${folderPath}`}
            >
              <span aria-hidden="true" className="text-text-dim">
                ▾{' '}
              </span>
              {folderPath}
            </p>
            <ul role="group" aria-labelledby={`folder-${folderPath}`} className="m-0 list-none p-0">
              {folderNodes.map((node) => {
                const isSelected = node.id === selectedNodeId;
                const isGmOnly = node.visibility === 'gm_only';
                return (
                  <li key={node.id} role="none">
                    <button
                      type="button"
                      role="treeitem"
                      aria-selected={isSelected}
                      onClick={() => onSelectNode(node.id)}
                      className={cn(
                        'my-px ml-3 flex w-[calc(100%-0.75rem)] cursor-pointer items-center gap-2',
                        'rounded-blob-sm px-2 py-[3px] text-left font-body text-[13.5px] text-text',
                        'hover:bg-panel-alt',
                        isSelected && 'bg-panel-alt shadow-[inset_0_0_0_1.5px_var(--color-character)]',
                      )}
                    >
                      <Badge color={nodeColor(node)} label={node.type} />
                      <span className="truncate">{node.title}</span>
                      {isGmOnly && (
                        <span className="ml-auto flex-none text-[10px] text-warn">
                          <span aria-hidden="true">🔒</span>
                          {/* Visibility is a glyph + text, never a hue (spec §4). */}
                          <span className="sr-only">GM only</span>
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>

      <Button variant="dashed" size="block" className="mt-3.5" onClick={onNewNote}>
        + New note
      </Button>
    </nav>
  );
}
