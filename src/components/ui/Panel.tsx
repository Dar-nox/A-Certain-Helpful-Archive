import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The sticky-note surface: a dashed, blob-cornered, slightly-tilted card.
 *
 * This is the app's most repeated shape (legend, initiative tracker, AI note,
 * field pills), so it lives here once instead of being re-typed per overlay.
 */
const panelVariants = cva('', {
  variants: {
    variant: {
      /** Default beige note card. */
      note: 'bg-panel border-[1.5px] border-dashed border-border rounded-blob',
      /** Lavender AI card — its own palette because it is a different voice. */
      ai: 'bg-ai-note-bg border-[1.5px] border-solid border-ai-note-border rounded-[3px]',
      /** Inset row inside another panel (initiative entries). */
      inset: 'bg-panel-alt border-[1.5px] border-dashed border-border rounded-blob-sm',
      /** Clean, low-doodle surface for readable prose (the editor body). */
      plain: 'bg-panel border-[1.5px] border-solid border-border rounded-md',
    },
    /** Floating cards get a soft dropped shadow; inline ones don't. */
    floating: { true: 'shadow-[2px_5px_12px_rgba(73,63,48,0.18)]', false: '' },
    padding: { none: '', sm: 'px-3 py-2.5', md: 'p-[15px_14px_13px]', lg: 'px-6 py-5' },
  },
  defaultVariants: { variant: 'note', floating: false, padding: 'sm' },
});

export interface PanelProps
  extends HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof panelVariants> {
  children?: ReactNode;
}

export function Panel({ className, variant, floating, padding, ...props }: PanelProps) {
  return (
    <div className={cn(panelVariants({ variant, floating, padding }), className)} {...props} />
  );
}

export { panelVariants };
