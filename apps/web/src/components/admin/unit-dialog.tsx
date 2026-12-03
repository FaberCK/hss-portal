'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type OrgUnitType, unitCodeSchema, unitNameSchema } from '@portal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useEnabledLocales } from '@/components/admin/locales-context';
import { FormField } from '@/components/form-field';
import { autonym } from '@/components/language-switcher';
import { PageSkeleton } from '@/components/portal/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAdminPermissions } from '@/lib/admin/permissions';
import { adminKeys } from '@/lib/admin/queries';
import { createUnit, getUnit, type UnitFields, updateUnit } from '@/lib/admin/unit-api';
import { sessionKeys } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';

/** What the dialog creates or edits; `null` = closed. */
export type UnitDialogTarget =
  | { mode: 'create'; type: OrgUnitType; parentId?: string; parentName?: string }
  | { mode: 'edit'; type: OrgUnitType; id: string; name: string }
  | null;

const schema = z.object({
  name: unitNameSchema,
  code: unitCodeSchema,
  status: z.enum(['ACTIVE', 'INACTIVE']),
  address: z.string().trim().max(500),
  description: z.string().trim().max(1000),
  defaultLocale: z.string(),
  defaultTimezone: z.string(),
});
type Values = z.input<typeof schema>;
type Output = z.output<typeof schema>;

const EMPTY: Values = {
  name: '',
  code: '',
  status: 'ACTIVE',
  address: '',
  description: '',
  defaultLocale: 'en',
  defaultTimezone: 'UTC',
};

/** Fields each level has besides name, code and status. */
const EXTRA_FIELDS: Record<OrgUnitType, ReadonlyArray<keyof UnitFields>> = {
  ORGANIZATION: ['defaultLocale', 'defaultTimezone'],
  DIVISION: [],
  PROPERTY: ['address'],
  DEPARTMENT: [],
  HUB: ['description'],
};

/**
 * Create/edit dialog of every unit level (organization, division, property, department,
 * HUB). In edit mode only changed fields are sent, which also keeps an Admin's property
 * edits within what the API lets Admins change (name and address).
 */
export function UnitDialog({ target, onClose }: { target: UnitDialogTarget; onClose: () => void }) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      {target ? (
        <DialogContent>
          <UnitForm
            key={target.mode === 'edit' ? target.id : `${target.type}-${target.parentId}`}
            target={target}
            onDone={onClose}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function UnitForm({
  target,
  onDone,
}: {
  target: NonNullable<UnitDialogTarget>;
  onDone: () => void;
}) {
  const t = useTranslations('admin');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const permissions = useAdminPermissions();
  const locales = useEnabledLocales();
  const timeZones = useMemo(() => Intl.supportedValuesOf('timeZone'), []);
  const ids = { status: useId(), locale: useId(), timezone: useId(), text: useId() };
  const extra = EXTRA_FIELDS[target.type];
  // Admins edit name and address of their properties only (see AccessService).
  const restricted = !permissions.isSuperAdmin;

  const existing = useQuery({
    queryKey: ['admin', 'unit', target.type, target.mode === 'edit' ? target.id : null],
    enabled: target.mode === 'edit',
    queryFn: () => getUnit(target.type, target.mode === 'edit' ? target.id : ''),
  });
  const form = useForm<Values, unknown, Output>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY,
  });
  const { errors, dirtyFields } = form.formState;

  useEffect(() => {
    if (!existing.data) return;
    const unit = existing.data as Partial<Record<keyof Values, string | null>>;
    form.reset({
      name: unit.name ?? '',
      code: unit.code ?? '',
      status: (unit.status as Values['status'] | undefined) ?? 'ACTIVE',
      address: unit.address ?? '',
      description: unit.description ?? '',
      defaultLocale: unit.defaultLocale ?? 'en',
      defaultTimezone: unit.defaultTimezone ?? 'UTC',
    });
  }, [existing.data, form]);

  const save = useMutation({
    mutationFn: (values: Output) => {
      const all: UnitFields = {
        name: values.name,
        code: values.code,
        status: values.status,
        address: values.address === '' ? null : values.address,
        description: values.description === '' ? null : values.description,
        defaultLocale: values.defaultLocale,
        defaultTimezone: values.defaultTimezone,
      };
      if (target.mode === 'create') return createUnit(target.type, target.parentId, all);
      const changed = Object.fromEntries(
        Object.entries(all).filter(([key]) => dirtyFields[key as keyof Values]),
      ) as UnitFields;
      return updateUnit(target.type, target.id, changed);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.all }),
        queryClient.invalidateQueries({ queryKey: sessionKeys.access }),
      ]);
      onDone();
    },
  });

  const title =
    target.mode === 'edit'
      ? t('units.editTitle', { name: target.name })
      : t(`units.addTitle.${target.type}`, { parent: target.parentName ?? '' });

  if (target.mode === 'edit' && existing.isPending) {
    return (
      <>
        <DialogTitle>{title}</DialogTitle>
        <PageSkeleton />
      </>
    );
  }

  return (
    <>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription className="sr-only">{title}</DialogDescription>
      <form
        method="post"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => void form.handleSubmit((values) => save.mutate(values))(event)}
      >
        {existing.isError ? <Alert tone="error">{errorMessage(existing.error)}</Alert> : null}
        {save.isError ? <Alert tone="error">{errorMessage(save.error)}</Alert> : null}
        <FormField label={t('units.fields.name')} error={errors.name} {...form.register('name')} />
        <FormField
          label={t('units.fields.code')}
          hint={t('units.fields.codeHint')}
          error={errors.code}
          readOnly={target.mode === 'edit' && restricted}
          disabled={target.mode === 'edit' && restricted}
          className="uppercase"
          {...form.register('code')}
        />
        {extra.includes('address') ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.text}>{t('units.fields.address')}</Label>
            <Textarea id={ids.text} rows={2} {...form.register('address')} />
          </div>
        ) : null}
        {extra.includes('description') ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.text}>{t('units.fields.description')}</Label>
            <Textarea id={ids.text} rows={3} {...form.register('description')} />
          </div>
        ) : null}
        {extra.includes('defaultLocale') ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.locale}>{t('units.fields.defaultLocale')}</Label>
            <NativeSelect id={ids.locale} {...form.register('defaultLocale')}>
              {locales.map((locale) => (
                <option key={locale} value={locale} lang={locale}>
                  {autonym(locale)}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : null}
        {extra.includes('defaultTimezone') ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.timezone}>{t('units.fields.defaultTimezone')}</Label>
            <NativeSelect id={ids.timezone} {...form.register('defaultTimezone')}>
              {timeZones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : null}
        {target.mode === 'edit' && !restricted ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.status}>{t('common.statusLabel')}</Label>
            <NativeSelect id={ids.status} {...form.register('status')}>
              <option value="ACTIVE">{t('common.status.ACTIVE')}</option>
              <option value="INACTIVE">{t('common.status.INACTIVE')}</option>
            </NativeSelect>
          </div>
        ) : null}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {t('common.actions.cancel')}
            </Button>
          </DialogClose>
          <Button type="submit" disabled={save.isPending}>
            {target.mode === 'create' ? t('common.actions.create') : t('common.actions.save')}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
