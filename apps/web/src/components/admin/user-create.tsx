'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  eidSchema,
  emailSchema,
  globalRoleSchema,
  personNameSchema,
  type CreateUserInput,
  type User,
} from '@portal/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { useEnabledLocales } from '@/components/admin/locales-context';
import { PageHeader } from '@/components/admin/page-header';
import { FormField } from '@/components/form-field';
import { autonym } from '@/components/language-switcher';
import { LoadError, PageSkeleton } from '@/components/portal/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAdminPermissions } from '@/lib/admin/permissions';
import { adminKeys, useOrgTree } from '@/lib/admin/queries';
import { indexTree, unitLabel } from '@/lib/admin/units';
import { api, unwrap } from '@/lib/api/client';
import { useErrorMessage } from '@/lib/use-error-message';

const schema = z.object({
  email: emailSchema,
  eid: eidSchema,
  firstName: personNameSchema,
  lastName: personNameSchema,
  phone: z.union([
    z.literal(''),
    z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()-]{3,}$/)
      .max(40),
  ]),
  globalRole: globalRoleSchema,
  organizationId: z.string(),
  locale: z.string(),
  departmentId: z.string(),
});
type Values = z.input<typeof schema>;
type Output = z.output<typeof schema>;

/**
 * New user (plan.md section 11): creates an INVITED account; the API e-mails the
 * invitation in the user's language. Admins create USER accounts of their organization
 * and must place them in one of their departments (otherwise the account would fall out
 * of their scope at once); Super Admins choose the role and may skip the department.
 */
export function UserCreate() {
  const t = useTranslations('admin.users');
  const roles = useTranslations('portal.roles');
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const queryClient = useQueryClient();
  const permissions = useAdminPermissions();
  const locales = useEnabledLocales();
  const tree = useOrgTree();
  const units = useMemo(() => indexTree(tree.data), [tree.data]);
  const ids = { role: useId(), org: useId(), locale: useId(), department: useId(), hint: useId() };

  const organizations = units.byType.ORGANIZATION;
  const form = useForm<Values, unknown, Output>({
    resolver: zodResolver(schema),
    values: {
      email: '',
      eid: '',
      firstName: '',
      lastName: '',
      phone: '',
      globalRole: 'USER',
      organizationId: permissions.organizationId ?? organizations[0]?.id ?? '',
      locale: '',
      departmentId: '',
    },
    resetOptions: { keepDirtyValues: true },
  });
  const { errors } = form.formState;
  const role = useWatch({ control: form.control, name: 'globalRole' });
  const organizationId = useWatch({ control: form.control, name: 'organizationId' });
  const departments = units.byType.DEPARTMENT.filter((d) => d.organizationId === organizationId);
  const needsDepartment = !permissions.isSuperAdmin;

  const create = useMutation({
    mutationFn: (values: Output): Promise<User> => {
      const body: CreateUserInput = {
        email: values.email,
        eid: values.eid,
        firstName: values.firstName,
        lastName: values.lastName,
        phone: values.phone === '' ? null : values.phone,
        globalRole: values.globalRole,
        organizationId:
          values.globalRole === 'SUPER_ADMIN' && !values.organizationId
            ? null
            : values.organizationId,
        locale: values.locale === '' ? null : (values.locale as CreateUserInput['locale']),
        memberships: values.departmentId
          ? [{ propertyDepartmentId: values.departmentId, isPrimary: true }]
          : undefined,
      };
      return unwrap(api.POST('/api/v1/users', { body }));
    },
    onSuccess: async (user) => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.all });
      router.push(`/admin/users/${user.id}`);
    },
  });

  if (tree.isPending || permissions.pending) return <PageSkeleton />;
  if (tree.isError) {
    return <LoadError message={errorMessage(tree.error)} onRetry={() => void tree.refetch()} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/admin/users"
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4 rtl:rotate-180" /> {t('detail.back')}
      </Link>
      <PageHeader title={t('form.newTitle')} />
      <Card className="flex flex-col gap-4">
        <CardDescription>{t('form.newDescription')}</CardDescription>
        <form
          method="post"
          noValidate
          className="flex max-w-xl flex-col gap-4"
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              if (needsDepartment && !values.departmentId) {
                form.setError('departmentId', { type: 'custom', message: 'department' });
                return;
              }
              create.mutate(values);
            })(event)
          }
        >
          {create.isError ? <Alert tone="error">{errorMessage(create.error)}</Alert> : null}
          <FormField
            label={t('form.email')}
            type="email"
            autoComplete="off"
            error={errors.email}
            {...form.register('email')}
          />
          <FormField
            label={t('form.eid')}
            hint={t('form.eidHint')}
            autoComplete="off"
            className="uppercase"
            maxLength={10}
            error={errors.eid}
            {...form.register('eid')}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('form.firstName')}
              error={errors.firstName}
              {...form.register('firstName')}
            />
            <FormField
              label={t('form.lastName')}
              error={errors.lastName}
              {...form.register('lastName')}
            />
          </div>
          <FormField
            label={t('form.phone')}
            type="tel"
            error={errors.phone}
            {...form.register('phone')}
          />
          {permissions.isSuperAdmin ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.role}>{t('form.role')}</Label>
              <NativeSelect id={ids.role} {...form.register('globalRole')}>
                {globalRoleSchema.options.map((value) => (
                  <option key={value} value={value}>
                    {roles(value)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : null}
          {permissions.isSuperAdmin && organizations.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.org}>{t('form.organization')}</Label>
              <NativeSelect id={ids.org} {...form.register('organizationId')}>
                {role === 'SUPER_ADMIN' ? (
                  <option value="">{t('form.organizationDefault')}</option>
                ) : null}
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.locale}>{t('form.language')}</Label>
            <NativeSelect id={ids.locale} {...form.register('locale')}>
              <option value="">{t('form.organizationDefault')}</option>
              {locales.map((locale) => (
                <option key={locale} value={locale} lang={locale}>
                  {autonym(locale)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.department}>{t('form.department')}</Label>
            <NativeSelect
              id={ids.department}
              aria-describedby={ids.hint}
              aria-invalid={errors.departmentId ? true : undefined}
              {...form.register('departmentId')}
            >
              <option value="">{t('form.noDepartment')}</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {unitLabel(department)}
                </option>
              ))}
            </NativeSelect>
            <p id={ids.hint} className="text-xs text-muted-foreground">
              {errors.departmentId ? (
                <span className="text-destructive">{t('form.departmentRequired')}</span>
              ) : (
                t('form.departmentHint')
              )}
            </p>
          </div>
          <div>
            <Button type="submit" disabled={create.isPending}>
              {t('form.create')}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
