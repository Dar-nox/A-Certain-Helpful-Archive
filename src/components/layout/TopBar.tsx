import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/ui/Tooltip';
import type { DemoPeer, DemoTabGroup } from '@/lib/demoData';

/** GM sees everything; Player is the redacted view. */
export type ViewMode = 'gm' | 'player';

export interface TopBarProps {
  tabGroups: DemoTabGroup[];
  peers: DemoPeer[];
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  onSelectTab?: (groupId: string, tabId: string) => void;
  onCloseTab?: (groupId: string, tabId: string) => void;
  onNewTab?: (groupId: string) => void;
}

/**
 * The 52px application chrome: brand, tab groups, presence, view-mode switch.
 */
export function TopBar({
  tabGroups,
  peers,
  mode,
  onModeChange,
  onSelectTab,
  onCloseTab,
  onNewTab,
}: TopBarProps) {
  return (
    <header className="flex h-topbar shrink-0 items-center gap-3.5 border-b-2 border-dashed border-border bg-panel px-4 py-2">
      <div className="rotate-jot-1 whitespace-nowrap font-hand text-[21px] font-bold">
        {/* The dot is pure brand. It uses `warn` (the app's warmest accent) rather
            than a faction hue — faction colours are per-campaign data and would
            make the wordmark change meaning between vaults. */}
        ACHA<span className="text-warn">.</span>
      </div>

      {/* Tab groups, separated by a dashed rule (mockup `.tabgroup + .tabgroup`). */}
      <div className="flex flex-1 items-center gap-5 overflow-hidden">
        {tabGroups.map((group, groupIndex) => (
          <div
            key={group.id}
            className={cn(
              'flex items-center gap-[7px]',
              groupIndex > 0 && 'border-l-2 border-dashed border-border pl-[18px]',
            )}
          >
            {group.tabs.map((tab) => {
              const isActive = tab.id === group.activeTabId;
              return (
                <span key={tab.id} className="flex items-center">
                  <button
                    type="button"
                    // A tab is a control, not decoration. `aria-current` marks
                    // the open one for assistive tech, which the mockup's
                    // colour-only `.active` class could not convey.
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onSelectTab?.(group.id, tab.id)}
                    className={cn(
                      'flex cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-blob',
                      'border-[1.5px] border-dashed border-border bg-panel-alt',
                      'px-[13px] pb-1.5 pt-[5px] font-hand text-sm text-text-dim',
                      isActive &&
                        'rotate-jot-2 border-solid bg-panel text-text ' +
                          // The mockup tinted the active graph tab with a faction
                          // hex. Chrome must not borrow campaign colours, so graph
                          // tabs take neutral ink instead.
                          (tab.kind === 'graph' ? 'border-text-dim' : 'border-character'),
                    )}
                  >
                    {tab.title}
                    {tab.unsaved === true && (
                      <>
                        {/* Unsaved state is a dot AND a word — never colour alone. */}
                        <span
                          aria-hidden="true"
                          className="size-[7px] rounded-full bg-warn"
                        />
                        <span className="sr-only">(unsaved changes)</span>
                      </>
                    )}
                  </button>
                  {tab.closable === true && (
                    <button
                      type="button"
                      aria-label={`Close ${tab.title}`}
                      onClick={() => onCloseTab?.(group.id, tab.id)}
                      className="ml-1 cursor-pointer rounded-full px-1 text-[13px] leading-none text-text-dim hover:text-text"
                    >
                      ×
                    </button>
                  )}
                </span>
              );
            })}
            <button
              type="button"
              aria-label="New tab"
              onClick={() => onNewTab?.(group.id)}
              className="cursor-pointer px-1 font-hand text-[17px] text-text-dim hover:text-text"
            >
              +
            </button>
          </div>
        ))}
      </div>

      {/* Presence: overlapping blob avatars, live dot for connected peers. */}
      <ul aria-label="People in this vault now" className="flex items-center">
        {peers.map((peer) => (
          <li key={peer.id} className="relative -ml-2">
            <Tooltip content={`${peer.name}${peer.online ? ' — here now' : ' — away'}`}>
              <span
                className="grid size-[30px] place-items-center rounded-blob-round border-2 border-panel font-hand text-xs font-bold text-white"
                style={{ backgroundColor: peer.color }}
              >
                <span aria-hidden="true">{peer.initials}</span>
                <span className="sr-only">{peer.name}</span>
              </span>
            </Tooltip>
            {peer.online && (
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 size-[9px] rounded-full border-2 border-panel bg-confirm"
              />
            )}
          </li>
        ))}
      </ul>

      <ViewModeSwitch mode={mode} onModeChange={onModeChange} />
    </header>
  );
}

/**
 * GM/Player view switch.
 *
 * !!! THIS IS A PREVIEW CONTROL, NOT AN ACCESS CONTROL. !!!
 *
 * Flipping to "Player view" only changes what THIS GM's screen renders, so a GM
 * can sanity-check what their table can see. It is NOT the security boundary and
 * must never be treated as one: enforcement lives server-side in the Convex
 * visibility filter that every `nodes`/`edges` query composes (spec §2d, §7).
 * A player account never receives gm_only documents over the wire in the first
 * place, regardless of this toggle. If you ever find yourself relying on this
 * state to keep a secret, that is a security bug — fix the query, not the UI.
 */
function ViewModeSwitch({ mode, onModeChange }: Pick<TopBarProps, 'mode' | 'onModeChange'>) {
  return (
    <div
      role="group"
      // Named as a preview so the affordance itself says what it is.
      aria-label="Preview as (GM preview only — does not change permissions)"
      className="flex overflow-hidden rounded-[20px] border-[1.5px] border-border font-hand text-[13px]"
    >
      {(['gm', 'player'] as const).map((value) => {
        const isSelected = mode === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onModeChange(value)}
            className={cn(
              'cursor-pointer border-0 bg-transparent px-[13px] py-1.5 font-hand text-text-dim',
              isSelected && 'text-white',
              isSelected && (value === 'gm' ? 'bg-warn' : 'bg-location'),
            )}
          >
            {value === 'gm' ? 'GM view' : 'Player view'}
          </button>
        );
      })}
    </div>
  );
}
