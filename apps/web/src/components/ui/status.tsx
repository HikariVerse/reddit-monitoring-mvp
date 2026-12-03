import { CheckCircle2, AlertTriangle, XCircle, Clock, Loader2, HelpCircle, MinusCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export type SemanticStatusKind =
  | 'ready'
  | 'running'
  | 'queued'
  | 'partial'
  | 'failed'
  | 'unknown'
  | 'empty'
  | 'paused';

const STATUS_META: Record<
  SemanticStatusKind,
  {
    variant: 'success' | 'info' | 'warning' | 'danger' | 'outline' | 'signal';
    defaultLabel: string;
    Icon: typeof CheckCircle2;
    spin?: boolean;
  }
> = {
  ready: { variant: 'success', defaultLabel: '已完成', Icon: CheckCircle2 },
  running: { variant: 'signal', defaultLabel: '运行中', Icon: Loader2, spin: true },
  queued: { variant: 'info', defaultLabel: '排队中', Icon: Clock },
  partial: { variant: 'warning', defaultLabel: '部分完成', Icon: AlertTriangle },
  failed: { variant: 'danger', defaultLabel: '失败', Icon: XCircle },
  unknown: { variant: 'outline', defaultLabel: '未知', Icon: HelpCircle },
  empty: { variant: 'outline', defaultLabel: '暂无数据', Icon: MinusCircle },
  paused: { variant: 'outline', defaultLabel: '已暂停', Icon: MinusCircle },
};

/**
 * Shared accessible status badge that pairs semantic color with icon and text.
 */
export function StatusBadge({
  status,
  label,
  className,
}: {
  status: SemanticStatusKind;
  label?: string;
  className?: string;
}) {
  const meta = STATUS_META[status] ?? STATUS_META.unknown;
  const { Icon } = meta;
  return (
    <Badge
      variant={meta.variant}
      role="status"
      className={cn('gap-1 font-medium', className)}
    >
      <Icon size={12} aria-hidden="true" className={meta.spin ? 'animate-spin' : undefined} />
      <span>{label ?? meta.defaultLabel}</span>
    </Badge>
  );
}
