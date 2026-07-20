import { cn } from '@/lib/utils';
import { Panel } from '@/components/ui/Panel';
import { factionPalette } from '@/lib/demoData';

export interface LegendProps {
  className?: string;
}

/** Axis 1 — node fill = identity. */
const TYPE_SWATCHES: { label: string; color: string }[] = [
  { label: 'character', color: 'var(--color-character)' },
  { label: 'location', color: 'var(--color-location)' },
  // Factions show a sample campaign colour, since they have no global token.
  { label: 'faction (identity colour)', color: factionPalette.bellato },
  { label: 'item', color: 'var(--color-item)' },
];

/** Axis 2 — edge hue + dash = relationship status. */
const EDGE_STYLES: { label: string; color: string; dashed: boolean; width: number }[] = [
  { label: 'confirmed edge', color: 'var(--color-confirm)', dashed: false, width: 2.4 },
  { label: 'AI-proposed', color: 'var(--color-ai)', dashed: true, width: 2.4 },
  { label: 'conflict', color: 'var(--color-warn)', dashed: false, width: 2.4 },
];

/**
 * The graph key.
 *
 * Load-bearing, not decoration: the whole colour system is only legible if the
 * two axes are spelled out somewhere on screen (spec §4).
 */
export function Legend({ className }: LegendProps) {
  return (
    <Panel
      aria-label="Graph legend"
      className={cn('rotate-jot-3 text-[11.5px] text-text-dim', className)}
    >
      <ul className="m-0 list-none p-0">
        {TYPE_SWATCHES.map((swatch) => (
          <li key={swatch.label} className="my-[3px] flex items-center gap-[7px]">
            <span
              aria-hidden="true"
              className="size-[11px] flex-none rounded-full"
              style={{ backgroundColor: swatch.color }}
            />
            {swatch.label}
          </li>
        ))}
        {EDGE_STYLES.map((edge, index) => (
          <li
            key={edge.label}
            className={cn('my-[3px] flex items-center gap-[7px]', index === 0 && 'mt-1.5')}
          >
            <span
              aria-hidden="true"
              className="h-0 w-[18px] flex-none"
              style={{
                borderTopWidth: edge.width,
                borderTopStyle: edge.dashed ? 'dashed' : 'solid',
                borderTopColor: edge.color,
              }}
            />
            {edge.label}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
