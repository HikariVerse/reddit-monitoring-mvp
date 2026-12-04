import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Select({
  className,
  children,
  controlSize = 'default',
  ...props
}: React.ComponentProps<'select'> & { controlSize?: 'sm' | 'default' }) {
  return (
    <div className="relative inline-flex items-center">
      <select
        data-slot="select"
        className={cn(
          controlSize === 'sm' ? 'h-8 text-[13px]' : 'h-9 text-sm',
          'w-full appearance-none rounded-[var(--ds-radius-control)] border border-control-border bg-card pr-8 pl-3 font-medium text-foreground outline-none transition-[color,border-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ds-ease-standard)] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 aria-invalid:border-danger aria-invalid:ring-3 aria-invalid:ring-danger/20',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        size={14}
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 text-text-muted"
      />
    </div>
  );
}
