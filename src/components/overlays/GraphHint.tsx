import { cn } from '@/lib/utils';

export interface GraphHintProps {
  className?: string;
}

/**
 * The small affordance hint in the graph pane's corner.
 *
 * Purely advisory, so it is `aria-hidden` and pointer-transparent: screen-reader
 * users reach nodes through the graph's own keyboard interface rather than by
 * dragging, and the hint must never intercept a drag aimed at a node beneath it.
 */
export function GraphHint({ className }: GraphHintProps) {
  return (
    <p
      aria-hidden="true"
      className={cn(
        'pointer-events-none m-0 -rotate-[0.5deg] font-hand text-xs text-text-dim',
        className,
      )}
    >
      ✦ drag any node ✦
    </p>
  );
}
