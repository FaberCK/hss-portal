import { type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Bordered surface for grouped content. */
export function Card({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section
      className={cn('rounded-lg border border-border bg-background p-6 shadow-sm', className)}
      {...props}
    />
  );
}

/** Heading of a {@link Card}; `as="h1"` when the card is the page's main content. */
export function CardTitle({
  className,
  as: Heading = 'h2',
  ...props
}: ComponentProps<'h2'> & { as?: 'h1' | 'h2' | 'h3' }) {
  return <Heading className={cn('text-lg font-semibold tracking-tight', className)} {...props} />;
}

/** Secondary text under a {@link CardTitle}. */
export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />;
}
