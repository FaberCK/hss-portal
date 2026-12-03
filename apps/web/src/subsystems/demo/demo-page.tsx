'use client';

import { type MeAccess } from '@portal/shared';
import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, unwrap } from '@/lib/api/client';
import { useMeAccess } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';

type Grant = MeAccess['subsystems'][number]['grants'][number];

/** One grant with a server-side access check (and a note form for editors). */
function GrantCard({ grant }: { grant: Grant }) {
  const t = useTranslations('subsystems.demo');
  const scopes = useTranslations('common.scopeTypes');
  const errorMessage = useErrorMessage();
  const noteId = useId();
  const [text, setText] = useState('');
  const unit = grant.scopeType === 'DEPARTMENT' || grant.scopeType === 'PROPERTY';

  const check = useMutation({
    mutationFn: () =>
      grant.scopeType === 'DEPARTMENT'
        ? unwrap(
            api.GET('/api/v1/s/demo/departments/{departmentId}', {
              params: { path: { departmentId: grant.scopeId } },
            }),
          )
        : grant.scopeType === 'PROPERTY'
          ? unwrap(
              api.GET('/api/v1/s/demo/properties/{propertyId}', {
                params: { path: { propertyId: grant.scopeId } },
              }),
            )
          : unwrap(api.GET('/api/v1/s/demo/overview')),
  });
  const note = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/v1/s/demo/properties/{propertyId}/notes', {
          params: { path: { propertyId: grant.scopeId } },
          body: { text },
        }),
      ),
  });

  return (
    <Card className="flex flex-col gap-3">
      <CardTitle as="h3" className="text-base">
        {t('page.grant', {
          role: t(`roles.${grant.roleCode}` as 'roles.viewer'),
          scopeType: scopes(grant.scopeType),
        })}
      </CardTitle>
      <CardDescription className="font-mono text-xs">{grant.scopeId}</CardDescription>
      <div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => check.mutate()}
          disabled={check.isPending}
        >
          {t('page.check')}
        </Button>
      </div>
      {check.isSuccess ? <Alert tone="success">{t('page.allowed')}</Alert> : null}
      {check.isError ? <Alert tone="error">{errorMessage(check.error)}</Alert> : null}
      {unit && grant.scopeType === 'PROPERTY' && grant.permissions.includes('notes.write') ? (
        <form
          method="post"
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            note.mutate();
          }}
        >
          <Label htmlFor={noteId}>{t('page.noteLabel')}</Label>
          <div className="flex gap-2">
            <Input
              id={noteId}
              value={text}
              maxLength={500}
              placeholder={t('page.notePlaceholder')}
              onChange={(event) => setText(event.target.value)}
            />
            <Button type="submit" size="sm" disabled={!text.trim() || note.isPending}>
              {t('page.noteSubmit')}
            </Button>
          </div>
          {note.isSuccess ? <Alert tone="success">{t('page.noteSent')}</Alert> : null}
          {note.isError ? <Alert tone="error">{errorMessage(note.error)}</Alert> : null}
        </form>
      ) : null}
    </Card>
  );
}

/**
 * Start page of the demo module: lists the user's grants in `demo` and lets them ask the
 * API to confirm each one, which exercises the permission guard end to end.
 */
export function DemoPage() {
  const t = useTranslations('subsystems.demo.page');
  const access = useMeAccess();
  const grants = access.data?.subsystems.find((s) => s.key === 'demo')?.grants ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-muted-foreground">{t('intro')}</p>
      </div>
      <h2 className="text-lg font-semibold">{t('grantsTitle')}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {grants.map((grant) => (
          <GrantCard key={`${grant.roleCode}:${grant.scopeType}:${grant.scopeId}`} grant={grant} />
        ))}
      </div>
    </div>
  );
}
