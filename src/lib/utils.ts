import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merge class names, resolving Tailwind conflicts so the *last* utility wins.
 *
 * Without `twMerge`, a caller passing `className="bg-panel-alt"` into a
 * component that already sets `bg-panel` would produce both classes and let
 * source order in the stylesheet decide — which is not what the caller meant.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
