import { type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Props of {@link Alert}. */
export type AlertProps = ComponentProps<'div'> & {
  /** `error` is announced immediately by screen readers; `info` politely. */
  tone?: 'info' | 'success' | 'error';
};

/** Inline message box (form errors, notices). */
export function Alert({ className, tone = 'info', ...props }: AlertProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-md border px-3 py-2 text-sm',
        tone === 'error' && 'border-destructive/50 text-destructive',
        tone === 'success' && 'border-emerald-600/40 text-emerald-700 dark:text-emerald-400',
        tone === 'info' && 'border-border text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}
