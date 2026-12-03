'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/** Props of {@link Pagination}. */
export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

/** "1–25 of 80" with previous/next buttons; hidden when everything fits on one page. */
export function Pagination({ page, pageSize, total, onPageChange }: PaginationProps) {
  const t = useTranslations('admin.common.pagination');
  if (total <= pageSize && page === 1) return null;
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <nav aria-label={t('label')} className="flex items-center justify-end gap-2 text-sm">
      <span className="text-muted-foreground">
        {t('summary', { from: String(from), to: String(to), total: String(total) })}
      </span>
      <Button
        variant="outline"
        size="icon"
        aria-label={t('previous')}
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft className="rtl:rotate-180" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        aria-label={t('next')}
        disabled={to >= total}
        onClick={() => onPageChange(page + 1)}
      >
        <ChevronRight className="rtl:rotate-180" />
      </Button>
    </nav>
  );
}
