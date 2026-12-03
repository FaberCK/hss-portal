import { type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Data table; scrolls horizontally on narrow screens instead of breaking the layout. */
export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  );
}

/** Header cell (`scope="col"` by default for screen readers). */
export function Th({ className, scope = 'col', ...props }: ComponentProps<'th'>) {
  return (
    <th
      scope={scope}
      className={cn(
        'border-b border-border px-3 py-2 text-start font-medium text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

/** Body cell. */
export function Td({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('border-b border-border px-3 py-2 align-top', className)} {...props} />;
}
