import * as React from 'react';
import { cn } from '@/lib/utils';

export type PageContainerMode = 'standard' | 'reading' | 'analysis' | 'form' | 'master-detail';

const MODE_CLASSES: Record<PageContainerMode, string> = {
  standard: 'max-w-[var(--page-standard)]',
  reading: 'max-w-[var(--page-reading)]',
  analysis: 'max-w-none',
  form: 'max-w-[var(--page-form)]',
  'master-detail': 'max-w-[var(--page-standard)]',
};

/**
 * Shared page container following DESIGN.md layout modes.
 * Widths apply to the main content area in CSS px.
 * Vertical rhythm uses the shared section spacing token so every page shares one baseline.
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
      className={cn('mx-auto w-full space-y-[var(--space-section)]', MODE_CLASSES[mode], className)}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * Shared page header with single H1, concise description, optional breadcrumbs, and action slot.
 * Page-level primary actions belong here; list-level filters belong in ListToolbar.
 */
export function PageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  meta,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  breadcrumbs?: React.ReactNode;
  actions?: React.ReactNode;
  /** Optional inline metadata rendered beside the H1 (e.g. scope, sample, coverage). */
  meta?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      data-slot="page-header"
      className={cn(
        'flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        {breadcrumbs && (
          <div className="flex flex-wrap items-center gap-1.5 text-[length:var(--ds-text-meta)] text-text-muted">
            {breadcrumbs}
          </div>
        )}
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="font-[family-name:var(--font-display)] text-[length:var(--ds-text-page-title)] font-[650] leading-[1.3] tracking-[-0.02em] text-foreground">
            {title}
          </h1>
          {meta && (
            <div className="flex flex-wrap items-center gap-2 text-[length:var(--ds-text-meta)] text-text-muted">
              {meta}
            </div>
          )}
        </div>
        {description && (
          <p className="max-w-3xl text-[length:var(--ds-text-small)] leading-[1.5] text-text-secondary">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:pt-0.5">{actions}</div>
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

/**
 * Shared section heading used inside a page for business modules and analysis blocks.
 * Keeps one 18px/650 role for every secondary heading across the workbench.
 */
export function SectionHeader({
  title,
  description,
  actions,
  as: As = 'h2',
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  as?: 'h2' | 'h3';
  className?: string;
}) {
  return (
    <div
      data-slot="section-header"
      className={cn('flex flex-wrap items-start justify-between gap-3', className)}
    >
      <div className="min-w-0 space-y-0.5">
        <As className="text-[length:var(--ds-text-section-title)] font-[650] leading-[1.45] text-foreground">
          {title}
        </As>
        {description && (
          <p className="text-[length:var(--ds-text-small)] leading-[1.5] text-text-secondary">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
