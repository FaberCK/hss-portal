import { type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Props of {@link Badge}. */
export type BadgeProps = ComponentProps<'span'> & {
  /** `muted` for inactive/neutral states, `warning` for states needing attention. */
  tone?: 'default' | 'muted' | 'success' | 'warning' | 'danger';
};

/** Small status label. Colour is never the only signal: the text says the state. */
export function Badge({ className, tone = 'default', ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        tone === 'default' && 'border-border',
        tone === 'muted' && 'border-border text-muted-foreground',
        tone === 'success' && 'border-success/50 text-success-text',
        tone === 'warning' && 'border-warning/60 text-warning-text',
        tone === 'danger' && 'border-destructive/50 text-destructive',
        className,
      )}
      {...props}
    />
  );
}
