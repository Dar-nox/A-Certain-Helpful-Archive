import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Hand-styled Radix tooltip.
 *
 * Radix is used unstyled — it supplies the behaviour the mockup's `title`
 * attributes lacked (keyboard focus triggers, escape-to-dismiss, correct
 * aria wiring, collision-aware positioning) while the beige/dashed look is
 * ours.
 */
export const TooltipProvider = TooltipPrimitive.Provider;

export interface TooltipProps {
  /** Tooltip text. Keep it short — this is a hint, not documentation. */
  content: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** The trigger. Must forward refs and accept props (Radix `asChild`). */
  children: ReactNode;
}

export function Tooltip({ content, side = 'bottom', children }: TooltipProps) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className={cn(
            'z-50 max-w-56 font-hand text-xs text-text',
            'bg-panel border-[1.5px] border-dashed border-border rounded-blob-sm',
            'px-2.5 py-1.5 shadow-[2px_4px_10px_rgba(73,63,48,0.18)]',
            'select-none',
          )}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
