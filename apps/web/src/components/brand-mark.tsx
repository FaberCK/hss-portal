import { type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * The VaultDesk logo (a shield drawn from two strokes), inline so it inherits the brand
 * accent and needs no extra request. Decorative: the portal name is always shown next to
 * it, so it is hidden from screen readers. `src/app/icon.svg` (the favicon) is the same
 * drawing; keep the two in step.
 */
export function BrandMark({ className, ...props }: ComponentProps<'svg'>) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth={4.6}
      aria-hidden
      focusable="false"
      className={cn('size-7 shrink-0 text-brand', className)}
      {...props}
    >
      <path d="M10.9 8.1Q32.3 5.1 52.7 7.1L31.5 42.8L19.4 27.6" />
      <path d="M40.3 17.2Q21.4 16.8 3.9 20.2C7.9 37.1 19.7 50.5 32.2 59.3C44.6 50.5 55.7 37.1 60.1 18.2" />
    </svg>
  );
}
