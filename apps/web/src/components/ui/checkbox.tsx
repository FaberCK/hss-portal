import { type ComponentProps, type ReactNode, useId } from 'react';
import { cn } from '@/lib/utils';

/** Props of {@link Checkbox}. */
export type CheckboxProps = Omit<ComponentProps<'input'>, 'type'> & {
  /** Visible label, clickable. */
  label: ReactNode;
};

/** Native checkbox with its label (keyboard and screen-reader friendly by default). */
export function Checkbox({ label, className, id, ...props }: CheckboxProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <div className={cn('flex items-center gap-2 text-sm', className)}>
      <input
        id={inputId}
        type="checkbox"
        className="size-4 rounded border-input accent-primary"
        {...props}
      />
      <label htmlFor={inputId}>{label}</label>
    </div>
  );
}
