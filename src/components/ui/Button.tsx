import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from '@radix-ui/react-slot';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Hand-drawn button.
 *
 * Every variant is a *real* <button> (or, with `asChild`, whatever element the
 * caller supplies) — the mockup used click-handlered <div>s, which are
 * unreachable by keyboard and invisible to screen readers.
 */
const buttonVariants = cva(
  // Kalam on chrome; doodle treatment stays off note content.
  'inline-flex items-center justify-center gap-2 font-hand whitespace-nowrap cursor-pointer ' +
    'transition-colors disabled:pointer-events-none disabled:opacity-50 select-none',
  {
    variants: {
      variant: {
        /** Affirmative action — the "Accept" green from the AI diff. */
        accept: 'bg-confirm text-white border-0 hover:brightness-105',
        /** Dismissive action — dashed outline, no fill, so it never competes. */
        reject: 'bg-transparent text-text-dim border-[1.5px] border-dashed border-border hover:bg-panel-alt',
        /** Dashed call-to-action block, e.g. "+ New note". */
        dashed:
          'w-full bg-panel-alt text-text border-2 border-dashed border-border hover:bg-panel',
        /** Chromeless icon/text button (tab close, tab add). */
        ghost: 'bg-transparent text-text-dim border-0 hover:text-text',
      },
      size: {
        sm: 'text-[13px] px-3.5 py-[5px] rounded-blob-sm',
        md: 'text-sm px-4 py-2 rounded-blob',
        block: 'text-sm px-3 py-2 rounded-blob-lg',
        icon: 'text-[13px] size-5 rounded-full p-0',
      },
    },
    defaultVariants: { variant: 'reject', size: 'sm' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** Render as the single child element instead of a <button> (Radix Slot). */
  asChild?: boolean;
  children?: ReactNode;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = 'button',
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      // `asChild` forwards to an arbitrary element, which may not accept `type`.
      {...(asChild ? {} : { type })}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { buttonVariants };
