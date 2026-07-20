import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export interface BadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'color'> {
  /**
   * The identity colour to fill with — a CSS colour or `var(--color-*)`
   * reference. This is axis 1 of the colour system (spec §4): what a node IS.
   * Passed in rather than derived from a `type` prop so faction nodes can supply
   * their per-campaign colour.
   */
  color: string;
  /**
   * Accessible name. A bare colour dot is meaningless to a screen reader, so
   * every badge states the type it encodes (e.g. "character"). Required.
   */
  label: string;
  size?: number;
}

/**
 * The small round type swatch used in the file tree and the graph legend.
 *
 * Decorative to the eye, semantic to the DOM: the colour is duplicated as text
 * in an sr-only span so the type survives for non-visual users and for anyone
 * who can't distinguish the beige-family hues.
 */
export function Badge({ color, label, size = 10, className, style, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-block flex-none rounded-full shadow-[0_0_0_2px_rgba(255,255,255,0.5)]',
        className,
      )}
      style={{ width: size, height: size, backgroundColor: color, ...style }}
      {...props}
    >
      <span className="sr-only">{label}</span>
    </span>
  );
}
