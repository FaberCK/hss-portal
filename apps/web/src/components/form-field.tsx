'use client';

import { useTranslations } from 'next-intl';
import { type ComponentProps, type ReactNode, useId } from 'react';
import { type FieldError } from 'react-hook-form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Maps a Zod issue (as reported by react-hook-form's Zod resolver) to a message key.
 * Zod's own messages are English developer text, so only the issue code is used. A
 * schema refinement can name a key directly via its message (e.g. `mismatch`).
 */
function validationKey(error: FieldError) {
  if (error.message === 'mismatch') return 'mismatch' as const;
  switch (error.type) {
    case 'too_small':
      return 'tooShort' as const;
    case 'too_big':
      return 'tooLong' as const;
    case 'invalid_format':
      return 'invalidFormat' as const;
    case 'invalid_type':
      return 'required' as const;
    default:
      return 'invalid' as const;
  }
}

/** Props of {@link FormField}. */
export type FormFieldProps = ComponentProps<'input'> & {
  /** Visible label. */
  label: string;
  /** Validation error of the field, if any. */
  error?: FieldError;
  /** Help text under the input. */
  hint?: ReactNode;
};

/**
 * Labelled input with an accessible hint and validation message (linked through
 * `aria-describedby`, flagged with `aria-invalid`).
 */
export function FormField({ label, error, hint, id, ...inputProps }: FormFieldProps) {
  const t = useTranslations('common.validation');
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = [hint ? hintId : undefined, error ? errorId : undefined]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={inputId}>{label}</Label>
      <Input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...inputProps}
      />
      {hint ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-xs text-destructive">
          {t(validationKey(error))}
        </p>
      ) : null}
    </div>
  );
}
