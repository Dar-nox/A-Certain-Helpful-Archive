import { cn } from '@/lib/utils';
import { Panel } from '@/components/ui/Panel';
import type { DemoCombatant } from '@/lib/demoData';
import type { ViewMode } from '@/components/layout/TopBar';

export interface InitiativeTrackerProps {
  sessionTitle: string;
  combatants: DemoCombatant[];
  /** Whose turn it is. */
  activeCombatantId: string | null;
  /** GM/Player preview mode. */
  mode: ViewMode;
  className?: string;
}

/**
 * Floating initiative order for the live session.
 *
 * gm_only combatants show "🔒 GM" where their HP would be — the players can see
 * that the Sentinel is in the order and when its turn comes up, without learning
 * how close it is to dying. That is deliberate table design, not an oversight.
 *
 * As always, the real redaction is server-side; a player's client is never sent
 * the hidden HP to begin with (spec §2d).
 */
export function InitiativeTracker({
  sessionTitle,
  combatants,
  activeCombatantId,
  mode,
  className,
}: InitiativeTrackerProps) {
  const ordered = [...combatants].sort((a, b) => a.order - b.order);

  return (
    <Panel
      floating
      aria-label={`Initiative order for ${sessionTitle}`}
      className={cn('rotate-jot-2 w-[210px]', className)}
    >
      <h2 className="mb-[7px] mt-0 font-hand text-sm font-bold text-text-dim">
        Initiative — {sessionTitle}
      </h2>
      <ol className="m-0 list-none p-0 text-[12.5px]">
        {ordered.map((combatant) => {
          const isActive = combatant.id === activeCombatantId;
          const isHidden = combatant.visibility === 'gm_only';
          // A GM previewing player view sees the same redaction the table sees.
          const showHp = combatant.hp !== undefined && !(isHidden && mode === 'player');

          return (
            <li
              key={combatant.id}
              aria-current={isActive ? 'true' : undefined}
              className={cn(
                'my-0.5 flex items-center gap-2 rounded-blob-sm border-[1.5px] border-dashed border-border bg-panel-alt px-[7px] py-1',
                isActive && '-rotate-[0.6deg] border-solid border-character bg-white',
              )}
            >
              <span aria-hidden="true" className="w-[15px] font-hand font-bold text-text-dim">
                {combatant.order}
              </span>
              <span className="truncate">{combatant.name}</span>
              <span className="ml-auto flex-none text-[11px] text-text-dim">
                {showHp && combatant.hp ? (
                  <>
                    HP <b className="text-warn">{combatant.hp.current}</b>/{combatant.hp.max}
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">🔒 GM</span>
                    <span className="sr-only">Hit points hidden — GM only</span>
                  </>
                )}
              </span>
              {isActive && <span className="sr-only">(current turn)</span>}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
