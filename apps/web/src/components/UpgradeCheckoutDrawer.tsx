import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  CreditCard,
  Info,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { liveFetch } from '../api/client';
import { formatApiError } from '../api/hooks';
import { DEFAULT_PUBLIC_PLANS, type PublicPlanCatalogItem } from '../api/subscription';
import type { Actor } from '../contracts/api';
import { useI18n } from '../i18n/translations';
import { date, duration, type Plan } from '../lib/subscription';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from './ui/drawer';

export type BillingCycle = 'monthly' | 'yearly';
export type CheckoutTier = 'pro' | 'team';
type PaymentMethod = 'wechat' | 'alipay' | 'bank';

interface UpgradeCheckoutDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actor: Actor | null;
  plan?: Plan;
  publicPlans?: PublicPlanCatalogItem[];
  billingCycle: BillingCycle;
  selectedTier: CheckoutTier;
  onOpenAuth: (tab?: 'login' | 'register', reason?: string, pendingTarget?: string) => void;
  onNavigate: (path: string) => void;
}

function makeSimOrderId() {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const tail = String(Math.floor(1000 + Math.random() * 9000));
  return `SIM-${ymd}-${tail}`;
}

export function UpgradeCheckoutDrawer({
  open,
  onOpenChange,
  actor,
  plan,
  publicPlans,
  billingCycle,
  selectedTier,
  onOpenAuth,
  onNavigate,
}: UpgradeCheckoutDrawerProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<PaymentMethod>('wechat');
  const [needInvoice, setNeedInvoice] = useState(false);
  const [teamNote, setTeamNote] = useState('');
  const [receipt, setReceipt] = useState<{ orderId: string; amount: string; methodLabel: string; createdAt: string; needInvoice?: boolean; note?: string } | null>(null);

  const catalog = publicPlans?.length ? publicPlans : DEFAULT_PUBLIC_PLANS;
  const freeSpec = catalog.find((item) => item.tier === 'free') ?? DEFAULT_PUBLIC_PLANS[0];
  const proSpec = catalog.find((item) => item.tier === 'pro') ?? DEFAULT_PUBLIC_PLANS[1];

  const isYearly = billingCycle === 'yearly';
  const proMonthly = isYearly ? 54 : 68;
  const proTotalLabel = isYearly ? '¥648 / 年' : '¥68 / 月';
  const methodLabels: Record<PaymentMethod, string> = {
    wechat: t('WeChat Pay (Simulated)', '微信支付（模拟）'),
    alipay: t('Alipay (Simulated)', '支付宝（模拟）'),
    bank: t('Corporate Transfer (Simulated)', '企业对公（模拟）'),
  };

  const preferenceMut = useMutation({
    mutationFn: (action: 'request' | 'withdraw') =>
      liveFetch('/workspace/subscription-preference', {
        method: 'POST',
        body: JSON.stringify(
          action === 'request'
            ? {
                action,
                targetTier: selectedTier,
                billingCycle,
                paymentMethod: method,
                needInvoice,
                ...(teamNote.trim() ? { note: teamNote.trim() } : {}),
              }
            : { action },
        ),
      }),
    onSuccess: (_, action) => {
      void queryClient.invalidateQueries({ queryKey: ['subscription'] });
      if (action === 'request') {
        setReceipt({
          orderId: makeSimOrderId(),
          amount: selectedTier === 'pro' ? proTotalLabel : isYearly ? '¥1,896 / 年起（定制报价）' : '¥198 / 月起（定制报价）',
          methodLabel: methodLabels[method],
          createdAt: new Date().toLocaleString('zh-CN'),
          needInvoice,
          note: teamNote.trim() || undefined,
        });
      } else {
        setReceipt(null);
      }
    },
  });

  const isAlreadyUnlimitedPro = plan?.tier === 'pro' && !plan.expiresAt;
  const isPendingRequest = Boolean(plan?.renewalRequestedAt);

  const diffRows = [
    {
      label: t('Daily Reports', '每日研究报告'),
      from: `${plan?.dailyReports ?? freeSpec.limits.dailyReports} 份`,
      to: selectedTier === 'pro' ? `${proSpec.limits.dailyReports} 份` : '按团队组定制',
    },
    {
      label: t('AI Assistant', '智能助手解读'),
      from: `${plan?.dailyAssistant ?? freeSpec.limits.dailyAssistant} 次/日`,
      to: selectedTier === 'pro' ? `${proSpec.limits.dailyAssistant} 次/日` : '按团队组定制',
    },
    {
      label: t('MCP Writes', 'MCP 写入额度'),
      from: `${plan?.dailyMcpWrites ?? freeSpec.limits.dailyMcpWrites} 次/日`,
      to: selectedTier === 'pro' ? `${proSpec.limits.dailyMcpWrites} 次/日` : '按团队组定制',
    },
    {
      label: t('Auto Emails', '自动邮件推送'),
      from: `${plan?.dailyEmails ?? freeSpec.limits.dailyEmails} 封/日`,
      to: selectedTier === 'pro' ? `${proSpec.limits.dailyEmails} 封/日` : '按团队组定制',
    },
    {
      label: t('Active Schedules', '启用定时计划'),
      from: `${plan?.maxSchedules ?? freeSpec.limits.maxSchedules} 个`,
      to: selectedTier === 'pro' ? `${proSpec.limits.maxSchedules} 个` : '无限扩展',
    },
    {
      label: t('Shortest Interval', '最短监测间隔'),
      from: duration(plan?.minMinutes ?? freeSpec.limits.minMinutes),
      to: selectedTier === 'pro' ? duration(proSpec.limits.minMinutes) : '1 小时 / 定制',
    },
    {
      label: t('Sample Limit', '单次样本上限'),
      from: `${(plan?.tier === 'pro' ? proSpec.workspace.maxBatchLimit : freeSpec.workspace.maxBatchLimit).toLocaleString()} 条`,
      to: selectedTier === 'pro' ? `${proSpec.workspace.maxBatchLimit.toLocaleString()} 条` : '私有归档无上限',
    },
  ];

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent side="right" className="w-[460px] max-w-[94vw] overflow-y-auto p-6">
        <DrawerTitle className="flex items-center gap-2 text-lg font-bold">
          <Sparkles size={18} style={{ color: 'var(--brand)' }} />
          <span>
            {selectedTier === 'pro'
              ? t('Upgrade to SIFTLINE Pro', '订阅 SIFTLINE Pro 专业版')
              : t('Team & Enterprise Plan', '预约 SIFTLINE Team 团队定制版')}
          </span>
        </DrawerTitle>
        <DrawerDescription className="mt-1 mb-4 text-xs text-muted-foreground">
          {t(
            'Simulated commercial checkout wired to the live workspace subscription approval workflow.',
            '商业化订阅结算台 · 对接平台真实配额与管理员审批引擎。',
          )}
        </DrawerDescription>

        <div className="checkout-banner">
          <Info size={16} />
          <div>
            <strong>{t('Simulated Billing Notice', '模拟结算说明（无真实扣款）')}</strong>
            <div>
              {t(
                'No external payment API is charged. Submitting creates a real upgrade request inside the workspace entitlement system.',
                '当前未接入第三方真实支付接口，不产生任何扣款；提交后将真实写入订阅审批流，由工作区管理员在「设置 → 成员与权限」一键核准生效。',
              )}
            </div>
          </div>
        </div>

        <div className="checkout-summary-card">
          <div className="checkout-summary-top">
            <strong>
              {selectedTier === 'pro'
                ? isYearly
                  ? t('Pro Plan · Annual', 'Pro 跨境专业版 · 年付')
                  : t('Pro Plan · Monthly', 'Pro 跨境专业版 · 月付')
                : t('Team Plan · 5+ Seats', 'Team 团队定制版 · 5 席位起')}
            </strong>
            <span className="checkout-summary-price">
              {selectedTier === 'pro' ? `¥${proMonthly}/月` : isYearly ? '¥158+/月' : '¥198+/月'}
            </span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            {selectedTier === 'pro'
              ? isYearly
                ? t('Billed ¥648 annually (save 20% vs monthly)', '按年计费 ¥648/年（较月付立省 ¥168）')
                : t('Flexible monthly renewal, cancel anytime', '按月灵活续费，到期后历史报告与数据保留')
              : t(
                  'Includes subscription_group batch quotas, RBAC + MFA, and private R4 archive options.',
                  '包含团队分组配额（subscription_group）、RBAC + MFA 权限治理与私有归档支持。',
                )}
          </div>
        </div>

        <table className="checkout-diff-table" aria-label={t('Entitlement upgrade comparison', '升级前后权益对比')}>
          <thead>
            <tr>
              <th>{t('Capability', '权益项')}</th>
              <th>{t('Current', '当前')}</th>
              <th>{t('After Upgrade', '升级后')}</th>
            </tr>
          </thead>
          <tbody>
            {diffRows.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td>{row.from}</td>
                <td className="checkout-diff-new">{row.to}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {!actor ? (
          <div style={{ display: 'grid', gap: 10 }}>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: 0 }}>
              {t('Sign in to link this simulated subscription order to your workspace account.', '请先登录账号，以将本次升级申请绑定至您的工作区账户。')}
            </p>
            <button
              type="button"
              className="ds-btn ds-btn--brand"
              style={{ justifyContent: 'center', height: 40 }}
              onClick={() => {
                onOpenChange(false);
                onOpenAuth('login', t('Sign in to submit an upgrade request.', '登录后即可提交订阅升级申请。'), '/pricing');
              }}
            >
              <span>{t('Sign In & Continue', '登录并继续提交')}</span>
              <ArrowRight size={14} />
            </button>
          </div>
        ) : isAlreadyUnlimitedPro && selectedTier === 'pro' ? (
          <div className="checkout-receipt">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--brand)' }}>
              <CheckCircle2 size={18} />
              <span>{t('Your account already has active long-term Pro access', '当前账户已是长期有效 Pro 方案')}</span>
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)' }}>
              {t('View live usage meters and token consumption in your quota settings.', '可前往「我的配额与可用能力」查看各项实时用量与重置时间。')}
            </p>
            <button
              type="button"
              className="ds-btn"
              style={{ justifyContent: 'center', marginTop: 4 }}
              onClick={() => {
                onOpenChange(false);
                onNavigate('/settings?tab=quota');
              }}
            >
              {t('View My Subscription', '查看我的订阅用量')}
            </button>
          </div>
        ) : isPendingRequest || receipt ? (
          <div className="checkout-receipt" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--brand)' }}>
              <CheckCircle2 size={18} />
              <span>{t('Upgrade Request Submitted', '模拟订单已提交 · 等待管理员核准')}</span>
            </div>
            <div className="checkout-receipt-row">
              <span>{t('Simulated Order ID', '模拟订单号')}</span>
              <code>{receipt?.orderId ?? 'SIM-PENDING-QUEUE'}</code>
            </div>
            <div className="checkout-receipt-row">
              <span>{t('Account', '申请账户')}</span>
              <strong>{actor.email}</strong>
            </div>
            <div className="checkout-receipt-row">
              <span>{t('Selected Billing', '方案与计费')}</span>
              <strong>{receipt?.amount ?? (selectedTier === 'pro' ? proTotalLabel : isYearly ? '¥158+/月' : '¥198+/月')}</strong>
            </div>
            {receipt?.needInvoice && (
              <div className="checkout-receipt-row">
                <span>{t('Invoice Receipt', '电子发票凭证')}</span>
                <span>{t('Simulated VAT receipt attached', '已标记附带模拟电子普票')}</span>
              </div>
            )}
            {receipt?.note && (
              <div className="checkout-receipt-row">
                <span>{t('Team Note', '定制备注')}</span>
                <span>{receipt.note}</span>
              </div>
            )}
            {plan?.renewalRequestedAt && (
              <div className="checkout-receipt-row">
                <span>{t('Submitted At', '提交时间')}</span>
                <span>{date(plan.renewalRequestedAt)}</span>
              </div>
            )}
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--muted)', lineHeight: 1.55 }}>
              {t(
                'Workspace Owners can approve and activate Pro or grant a 7-day trial immediately under Settings -> Members & Invites.',
                '工作区所有者可在「设置 → 成员与权限」中看到此待审批申请，一键开通 Pro 或授予试用期限，配额将实时生效。',
              )}
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="ds-btn"
                onClick={() => {
                  onOpenChange(false);
                  onNavigate('/settings?tab=quota');
                }}
              >
                {t('Open My Quotas', '查看我的订阅')}
              </button>
              {actor.role === 'owner' && (
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost"
                  onClick={() => {
                    onOpenChange(false);
                    onNavigate('/settings?tab=members');
                  }}
                >
                  {t('Go to Admin Approval', '前往管理员审批')}
                </button>
              )}
              <button
                type="button"
                className="ds-btn ds-btn--ghost"
                disabled={preferenceMut.isPending}
                onClick={() => preferenceMut.mutate('withdraw')}
              >
                {t('Withdraw Request', '撤回申请')}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>
                {t('Simulated Payment Channel', '选择模拟结算方式')}
              </div>
              <div className="checkout-methods" role="radiogroup" aria-label={t('Simulated payment method', '模拟结算方式')}>
                {([
                  ['wechat', '微信支付', Smartphone],
                  ['alipay', '支付宝', Wallet],
                  ['bank', '对公转账', Building2],
                ] as const).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={method === key}
                    className={`checkout-method-btn ${method === key ? 'is-selected' : ''}`}
                    onClick={() => setMethod(key)}
                  >
                    <Icon size={16} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {selectedTier === 'team' && (
              <label style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
                <span>{t('Team size & deployment needs (optional)', '团队人数与部署诉求（选填）')}</span>
                <textarea
                  className="wb-input"
                  rows={2}
                  value={teamNote}
                  onChange={(e) => setTeamNote(e.target.value)}
                  placeholder={t('e.g., 10 cross-border analysts, private R4 archive, custom daily quota', '例如：10 人跨境选品团队、需要私有归档与独立 API 预算')}
                />
              </label>
            )}

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--muted)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={needInvoice}
                onChange={(e) => setNeedInvoice(e.target.checked)}
              />
              <span>{t('Require simulated VAT invoice receipt', '同时生成模拟电子增值税普通发票凭证')}</span>
            </label>

            {preferenceMut.error && (
              <div role="alert" style={{ fontSize: 12.5, color: 'var(--sem-red)' }}>
                {formatApiError(preferenceMut.error)}
              </div>
            )}

            <button
              type="button"
              className="ds-btn ds-btn--brand"
              style={{ justifyContent: 'center', height: 42, fontSize: 14 }}
              disabled={preferenceMut.isPending}
              onClick={() => preferenceMut.mutate('request')}
            >
              <CreditCard size={15} />
              <span>
                {preferenceMut.isPending
                  ? t('Submitting request...', '正在提交订阅申请…')
                  : selectedTier === 'pro'
                    ? t(`Simulate Confirm (${proTotalLabel})`, `模拟确认并提交升级申请（${proTotalLabel}）`)
                    : t('Submit Team Upgrade Inquiry', '提交团队定制升级申请')}
              </span>
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--faint)', justifyContent: 'center' }}>
              <ShieldCheck size={13} />
              <span>{t('Zero real charge · Full operational audit trail', '模拟支付 0 扣款 · 全程写入平台真实审批与审计日志')}</span>
            </div>
          </div>
        )}
      </DrawerContent>
    </Drawer>
  );
}
