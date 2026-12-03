'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Dialog as Primitive } from 'radix-ui';
import { type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Accessible modal dialog (Radix): focus trap, Escape to close, labelled by its title. */
export const Dialog = Primitive.Root;
/** Element that opens the {@link Dialog}. */
export const DialogTrigger = Primitive.Trigger;
/** Element that closes the {@link Dialog}. */
export const DialogClose = Primitive.Close;

/** The dialog panel with a dimmed backdrop and a close button. */
export function DialogContent({
  className,
  children,
  ...props
}: ComponentProps<typeof Primitive.Content>) {
  const t = useTranslations('admin.common.actions');
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
      <Primitive.Content
        className={cn(
          'fixed start-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-lg border border-border bg-background p-6 shadow-lg rtl:translate-x-1/2',
          className,
        )}
        {...props}
      >
        {children}
        <Primitive.Close
          className="absolute end-4 top-4 rounded-sm opacity-70 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t('close')}
        >
          <X className="size-4" />
        </Primitive.Close>
      </Primitive.Content>
    </Primitive.Portal>
  );
}

/** Title of a {@link DialogContent}; required for screen readers. */
export function DialogTitle({ className, ...props }: ComponentProps<typeof Primitive.Title>) {
  return (
    <Primitive.Title
      className={cn('pe-6 text-lg font-semibold tracking-tight', className)}
      {...props}
    />
  );
}

/** Explanation under the {@link DialogTitle}. */
export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof Primitive.Description>) {
  return (
    <Primitive.Description className={cn('text-sm text-muted-foreground', className)} {...props} />
  );
}

/** Row of dialog buttons, primary action last. */
export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-wrap justify-end gap-2', className)} {...props} />;
}
