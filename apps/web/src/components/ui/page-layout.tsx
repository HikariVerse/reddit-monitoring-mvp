import * as React from 'react';
import { cn } from '@/lib/utils';

export type PageContainerMode = 'standard' | 'reading' | 'analysis' | 'form' | 'master-detail';

const MODE_CLASSES: Record<PageContainerMode, string> = {
  standard: 'max-w-[1480px]',
  reading: 'max-w-[960px]',
  analysis: 'max-w-none',
  form: 'max-w-[800px]',
  'master-detail': 'max-w-[1480px]',
};

/**
 * Shared page container following DESIGN.md layout modes.
 * Widths apply to the main content area in CSS px.
 */
export function PageContainer({
  mode = 'standard',
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & { mode?: PageContainerMode }) {
  return (
    <div
      data-slot="page-container"
      data-mode={mode}
      className={cn('mx-auto w-full space-y-6', MODE_CLASSES[mode], className)}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * Shared page header with single H1, concise description, optional breadcrumbs, and action slot.
 */
export function PageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  breadcrumbs?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      data-slot="page-header"
      className={cn('flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between', className)}
    >
      <div className="min-w-0 space-y-1">
        {breadcrumbs && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
            {breadcrumbs}
          </div>
        )}
        <h1 className="font-[family-name:var(--font-display)] text-[24px] font-[650] leading-[1.3] tracking-[-0.015em] text-foreground">
          {title}
        </h1>
        {description && (
          <p className="max-w-3xl text-[13px] leading-[1.5] text-text-secondary">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:pt-0.5">
          {actions}
        </div>
      )}
    </header>
  );
}

/**
 * Shared toolbar for list filtering, search, and secondary actions.
 */
export function ListToolbar({
  left,
  right,
  className,
}: {
  left?: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="list-toolbar"
      className={cn('flex flex-wrap items-center justify-between gap-3 py-1', className)}
    >
      <div className="flex flex-wrap items-center gap-2">{left}</div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}
