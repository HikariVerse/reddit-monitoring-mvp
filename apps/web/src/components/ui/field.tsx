import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Shared form field wrapper with consistent label, required indicator, hint, and error message.
 */
export function Field({
  label,
  htmlFor,
  required = false,
  hint,
  error,
  className,
  children,
}: {
  label?: React.ReactNode;
  htmlFor?: string;
  required?: boolean;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div data-slot="field" className={cn('space-y-1.5', className)}>
      {label && (
        <label
          htmlFor={htmlFor}
          className="block text-[13px] font-medium leading-[1.4] text-foreground"
        >
          {label}
          {required && <span className="ml-1 text-danger" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {hint && !error && (
        <p className="text-xs leading-[1.5] text-text-muted">{hint}</p>
      )}
      {error && (
        <p role="alert" className="text-xs leading-[1.5] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
