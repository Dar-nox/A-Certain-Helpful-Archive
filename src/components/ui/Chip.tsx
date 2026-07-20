import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * A small pill label.
 *
 * Three jobs, three variants: the filled `type` chip beside a note title, the
 * dashed `field` pill for key/value metadata, and the flat `plain` chip used
 * inside the AI diff. All Kalam — chips are chrome, not content.
 */
const chipVariants = cva('inline-flex items-center gap-1.5 whitespace-nowrap font-hand', {
  variants: {
    variant: {
      /** Solid identity fill; colour supplied by the caller via `style`. */
      type: 'text-white text-xs px-3 py-[3px] rounded-blob-pill rotate-jot-4',
      /** Dashed metadata pill. Body font — it carries readable content. */
      field:
        'font-body text-[13px] bg-panel border-[1.5px] border-dashed border-border rounded-blob-sm px-3 py-[5px]',
      /** Neutral chip on the lavender AI note. */
      plain:
        'font-body text-[11.5px] bg-white text-text border border-ai-note-border rounded-lg px-[7px] py-px',
      /** Toggleable mode chip (Organizer / Creative). */
      mode: 'text-xs px-2.5 py-[3px] rounded-xl border-[1.5px] border-dashed border-[#c3b0d6] text-[#6c5c82]',
    },
    /** `mode` chips only: the selected state fills with the AI hue. */
    selected: { true: '', false: '' },
  },
  compoundVariants: [
    {
      variant: 'mode',
      selected: true,
      className: 'bg-ai text-white border-solid border-ai',
    },
  ],
  defaultVariants: { variant: 'plain', selected: false },
});

export interface ChipProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof chipVariants> {
  /** Bold lead-in, used by `field` chips as the key ("Faction"). */
  label?: ReactNode;
  children?: ReactNode;
}

export function Chip({ className, variant, selected, label, children, ...props }: ChipProps) {
  return (
    <span className={cn(chipVariants({ variant, selected }), className)} {...props}>
      {label !== undefined && (
        <b className="font-hand font-bold text-text-dim">{label}</b>
      )}
      {children}
    </span>
  );
}

export { chipVariants };
