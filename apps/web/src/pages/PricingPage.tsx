import { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Calculator,
  Check,
  Crown,
  Minus,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { DEFAULT_PUBLIC_PLANS, usePublicPlansQuery, useSubscriptionQuery } from '../api/subscription';
import {
  UpgradeCheckoutDrawer,
  type BillingCycle,
  type CheckoutTier,
} from '../components/UpgradeCheckoutDrawer';
import type { Actor } from '../contracts/api';
import { useI18n } from '../i18n/translations';
import { duration, labels } from '../lib/subscription';
import '../styles/pricing.css';

interface PricingPageProps {
  actor: Actor | null;
  onNavigate: (path: string) => void;
  onOpenAuth: (tab?: 'login' | 'register', reason?: string, pendingTarget?: string) => void;
}

export function PricingPage({ actor, onNavigate, onOpenAuth }: PricingPageProps) {
  const { t } = useI18n();
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('yearly');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTier, setSelectedTier] = useState<CheckoutTier>('pro');

  // Interactive ROI calculator state
  const [monthlyStudies, setMonthlyStudies] = useState(12);
  const [teamSeats, setTeamSeats] = useState(3);

  const publicPlansQ = usePublicPlansQuery();
  const subQ = useSubscriptionQuery(actor?.userId, false);
  const plan = subQ.data;

  const plans = publicPlansQ.data?.plans?.length ? publicPlansQ.data.plans : DEFAULT_PUBLIC_PLANS;
  const freeSpec = plans.find((item) => item.tier === 'free') ?? DEFAULT_PUBLIC_PLANS[0];
  const proSpec = plans.find((item) => item.tier === 'pro') ?? DEFAULT_PUBLIC_PLANS[1];

  const isYearly = billingCycle === 'yearly';
  const proMonthlyPrice = isYearly ? 54 : 68;
  const teamMonthlyPrice = isYearly ? 158 : 198;

  const openCheckout = (tier: CheckoutTier) => {
    setSelectedTier(tier);
    setDrawerOpen(true);
  };

  // ROI calculation: traditional research averages ~1.5 analyst-days (¥900/study)
  const traditionalMonthlyCost = monthlyStudies * 900;
  const recommendedSiftlineSub = teamSeats >= 4 ? teamMonthlyPrice + Math.max(0, teamSeats - 5) * 38 : proMonthlyPrice * teamSeats;
  const estimatedAiMarginalCost = monthlyStudies * 2;
  const siftlineTotalCost = recommendedSiftlineSub + estimatedAiMarginalCost;
  const monthlySavings = Math.max(0, traditionalMonthlyCost - siftlineTotalCost);
  const roiMultiple = siftlineTotalCost > 0 ? (traditionalMonthlyCost / siftlineTotalCost).toFixed(1) : '—';
  const hoursSaved = monthlyStudies * 10;

  const matrixGroups = [
    {
      group: t('1. Multi-Source Explore & Archive', '一、多源智能探索与历史归档'),
      rows: [
        {
          name: t('Information Feed & AI Release Calendar', '多频道资讯信息流 & AI 发布日历'),
          free: '全量开放',
          pro: '全量开放',
          team: '全量开放 + 私有源',
        },
        {
          name: t('Polysemy Sense Disambiguation & 14-Panel BI', '多义词词义消歧 + 14 维互动 BI 面板'),
          free: true,
          pro: true,
          team: true,
        },
        {
          name: t('Single Study Sample Cap', '单次探索/采集样本上限'),
          free: `${freeSpec.workspace.maxBatchLimit.toLocaleString()} 条`,
          pro: `${proSpec.workspace.maxBatchLimit.toLocaleString()} 条`,
          team: '按私有归档自定义',
        },
        {
          name: t('Live Collection Lookback Window', '实时采集默认回溯窗口'),
          free: `${freeSpec.workspace.maxLookbackDays} 天`,
          pro: `${proSpec.workspace.maxLookbackDays} 天`,
          team: '90 天+ / R4 历史全库',
        },
        {
          name: t('Custom Provider & Budget Selection', '自选采集通道与预算策略'),
          free: freeSpec.workspace.allowProviderChoice,
          pro: proSpec.workspace.allowProviderChoice,
          team: true,
        },
      ],
    },
    {
      group: t('2. AI Grounded Reports & Cost Governance', '二、AI 证据报告与成本治理'),
      rows: [
        {
          name: t('Daily Report Runs', '每日研究报告生成额度'),
          free: `${freeSpec.limits.dailyReports} 份 / 日`,
          pro: `${proSpec.limits.dailyReports} 份 / 日`,
          team: '团队分组灵活扩容',
        },
        {
          name: t('Inline Evidence Citations & Verifiable Anchors', '结论原文引用锚点与证据回查'),
          free: true,
          pro: true,
          team: true,
        },
        {
          name: t('Pre-Run Token / Cost Budget Guardrail', '报告提交前 Token/算力成本预估护栏'),
          free: true,
          pro: true,
          team: '独立团队预算上限',
        },
        {
          name: t('Charts PNG + Standalone HTML / CSV Export', '全量 14 面板 PNG 导图 + HTML/CSV 导出'),
          free: freeSpec.workspace.exportEnabled,
          pro: proSpec.workspace.exportEnabled,
          team: true,
        },
      ],
    },
    {
      group: t('3. Continuous Monitoring & Email Delivery', '三、持续监测与定时邮件推送'),
      rows: [
        {
          name: t('Research Projects Cap', '可建研究项目数量'),
          free: `${freeSpec.workspace.maxProjects} 个`,
          pro: `${proSpec.workspace.maxProjects} 个`,
          team: '无上限',
        },
        {
          name: t('Active Scheduled Pipelines', '同时启用的定时监测/周期报告计划'),
          free: `${freeSpec.limits.maxSchedules} 个`,
          pro: `${proSpec.limits.maxSchedules} 个`,
          team: '按分组自定义（最高 500）',
        },
        {
          name: t('Shortest Schedule Interval', '最短自动化调度间隔'),
          free: duration(freeSpec.limits.minMinutes),
          pro: duration(proSpec.limits.minMinutes),
          team: '小时级 / 专属队列',
        },
        {
          name: t('Daily Automated Email Digests', '每日自动邮件简报投递上限'),
          free: `${freeSpec.limits.dailyEmails} 封 / 日`,
          pro: `${proSpec.limits.dailyEmails} 封 / 日`,
          team: '团队多收件人分组推送',
        },
      ],
    },
    {
      group: t('4. Intelligent Assistant & Personal MCP', '四、智能助手与个人 MCP 集成'),
      rows: [
        {
          name: t('Daily Assistant Interpretations & Planning', '智能助手每日解读与规划次数'),
          free: `${freeSpec.limits.dailyAssistant} 次 / 日`,
          pro: `${proSpec.limits.dailyAssistant} 次 / 日`,
          team: '高频配额 + 专属模型凭证',
        },
        {
          name: t('Daily Personal MCP Write Calls', '个人 MCP 每日写入调用（Claude / Cursor）'),
          free: `${freeSpec.limits.dailyMcpWrites} 次 / 日`,
          pro: `${proSpec.limits.dailyMcpWrites} 次 / 日`,
          team: '团队级 Agent 接入',
        },
      ],
    },
    {
      group: t('5. Security, Governance & Deployment', '五、权限治理、安全与私有部署'),
      rows: [
        {
          name: t('RBAC Roles & MFA Protection', '多角色权限隔离（Owner/Admin/Viewer）与 MFA'),
          free: '基础账户安全',
          pro: '支持 MFA 双因子',
          team: '完整 RBAC + 强制 MFA',
        },
        {
          name: t('Team Group Quotas & Member Exceptions', '多店铺/团队分组批量配额与成员临时扩容'),
          free: false,
          pro: false,
          team: true,
        },
        {
          name: t('Full Audit Logs & Credential Rotation', '全链路操作审计日志与主密钥轮换'),
          free: '个人操作记录',
          pro: '个人操作记录',
          team: '管理员全站审计视图',
        },
      ],
    },
  ];

  const renderMatrixCell = (value: string | boolean) => {
    if (typeof value === 'boolean') {
      return value ? (
        <span className="pricing-matrix-yes">
          <Check size={14} />
          <span>{t('Included', '支持')}</span>
        </span>
      ) : (
        <span className="pricing-matrix-no" aria-label={t('Not included', '不包含')}>
          <Minus size={14} />
        </span>
      );
    }
    return <span>{value}</span>;
  };

  return (
    <div className="pricing-page">
      {/* 1. Hero & Billing Cycle Controls */}
      <section className="pricing-hero">
        <div className="pricing-eyebrow">
          <Sparkles size={13} />
          <span>{t('Commercial Plans · Live Entitlement Policies', 'SaaS 商业化方案 · 实时同步后台配额策略')}</span>
        </div>
        <h1>{t('Transparent Plans for Cross-Border Research Teams', '为跨境电商研究团队打造的透明订阅方案')}</h1>
        <p>
          {t(
            'Start free with multi-source exploration and verifiable citations. Scale to Pro or Team for 10× daily capacity, hourly monitoring, and automated email delivery.',
            '从个人免费多源探索起步，随着选品与竞品监测规模增长，平滑升级至 10 倍日配额、小时级自动化监测、个人 MCP 高频写入与团队级权限治理。',
          )}
        </p>

        <div className="pricing-controls">
          <div className="pricing-cycle-toggle" role="group" aria-label={t('Billing cycle', '计费周期')}>
            <button
              type="button"
              className={`pricing-cycle-btn ${billingCycle === 'monthly' ? 'is-active' : ''}`}
              aria-pressed={billingCycle === 'monthly'}
              onClick={() => setBillingCycle('monthly')}
            >
              {t('Monthly', '按月计费')}
            </button>
            <button
              type="button"
              className={`pricing-cycle-btn ${billingCycle === 'yearly' ? 'is-active' : ''}`}
              aria-pressed={billingCycle === 'yearly'}
              onClick={() => setBillingCycle('yearly')}
            >
              <span>{t('Yearly', '按年计费')}</span>
              <span className="pricing-save-pill">{t('Save 20%', '省 20%')}</span>
            </button>
          </div>

          {actor && plan && (
            <div className="pricing-status-bar">
              <span>
                {t('Current Plan:', '当前方案：')}
                <strong>{plan.tier.toUpperCase()}</strong>
                {' · '}
                {labels[plan.status] ?? plan.status}
              </span>
              <button
                type="button"
                className="pricing-status-link"
                onClick={() => onNavigate('/settings?tab=quota')}
              >
                {t('My usage →', '查看实时用量 →')}
              </button>
            </div>
          )}
        </div>

        <p className="pricing-sim-note">
          {t(
            'Simulated commercialization environment: pricing and checkout are for showcase; quota enforcement and admin approvals run on live platform subscription policies.',
            '说明：当前报价与结账流程为 SaaS 商业化模拟展示（不接入真实支付扣款），所有配额数值、升级申请与管理员核准均实时运行在平台真实订阅引擎之上。',
          )}
        </p>

        <ol className="pricing-loop-stepper" aria-label={t('SaaS commercialization simulation flow', 'SaaS 商业化模拟闭环步骤')}>
          <li>
            <strong>01</strong>
            <span>{t('Compare plans & ROI', '对比套餐与调研 ROI')}</span>
          </li>
          <li>
            <strong>02</strong>
            <span>{t('Simulate checkout', '微信/支付宝/对公模拟下单')}</span>
          </li>
          <li>
            <strong>03</strong>
            <span>{t('Live admin approval', '工作区管理员实时核准')}</span>
          </li>
          <li>
            <strong>04</strong>
            <span>{t('Live quota enforcement', '工作台研究与自动化配额生效')}</span>
          </li>
        </ol>
      </section>

      {/* 2. Three-Tier Plan Cards */}
      <section className="pricing-grid" aria-label={t('Subscription tiers', '订阅套餐卡片')}>
        {/* Free */}
        <article className="pricing-card">
          <div className="pricing-card-head">
            <h2 className="pricing-card-title">{t('Free · Explorer', 'Free · 个人探索版')}</h2>
            {plan?.tier === 'free' && <span className="pricing-current-tag">{t('Current', '当前方案')}</span>}
          </div>
          <p className="pricing-card-desc">
            {t(
              'Ideal for individual product scouts validating market demand and testing verifiable AI reports.',
              '适合个人跨境卖家与研究员快速验证品类声量、体验多义词探索与可核查 AI 报告。',
            )}
          </p>
          <div className="pricing-price-block">
            <span className="pricing-price-amount">¥0</span>
            <span className="pricing-price-unit">{t('/ forever', '/ 永久免费')}</span>
          </div>
          <p className="pricing-price-sub">{t('No payment required · Instant workspace access', '注册即用，历史报告按原权限保留')}</p>

          <button
            type="button"
            className="ds-btn ds-btn--ghost pricing-card-cta"
            onClick={() =>
              actor
                ? onNavigate('/explore')
                : onOpenAuth('register', t('Create a free SIFTLINE account.', '免费注册 SIFTLINE 账户开始探索。'), '/explore')
            }
          >
            <span>{actor ? t('Continue in Workbench', '进入工作台探索') : t('Start Free', '立即免费使用')}</span>
            <ArrowRight size={14} />
          </button>

          <div className="pricing-quota-pills">
            <div className="pricing-quota-pill">
              <span>{t('Daily Reports', '每日报告')}</span>
              <strong>{freeSpec.limits.dailyReports} 份 / 日</strong>
            </div>
            <div className="pricing-quota-pill">
              <span>{t('Assistant', '智能助手')}</span>
              <strong>{freeSpec.limits.dailyAssistant} 次 / 日</strong>
            </div>
            <div className="pricing-quota-pill">
              <span>{t('Schedules', '定时计划')}</span>
              <strong>{freeSpec.limits.maxSchedules} 个 · {duration(freeSpec.limits.minMinutes)}</strong>
            </div>
            <div className="pricing-quota-pill">
              <span>{t('Sample Cap', '单次样本')}</span>
              <strong>{freeSpec.workspace.maxBatchLimit.toLocaleString()} 条</strong>
            </div>
          </div>

          <ul className="pricing-feature-list">
            <li><Check size={15} /><span>多频道资讯信息流与 AI 发布日历全量阅读</span></li>
            <li><Check size={15} /><span>多义词智能探索 + 14 维互动 BI 面板与 PNG 导图</span></li>
            <li><Check size={15} /><span>支持 {freeSpec.workspace.maxProjects} 个研究项目与原始证据收藏库</span></li>
            <li><Check size={15} /><span>每日 {freeSpec.limits.dailyEmails} 封自动邮件简报 & {freeSpec.limits.dailyMcpWrites} 次 MCP 写入</span></li>
          </ul>
        </article>

        {/* Pro (Featured) */}
        <article className="pricing-card is-featured">
          <div className="pricing-card-badge">
            <Crown size={12} />
            <span>{t('Most Popular', '跨境团队主推')}</span>
          </div>
          <div className="pricing-card-head">
            <h2 className="pricing-card-title">{t('Pro · Seller Pro', 'Pro · 跨境专业版')}</h2>
            {plan?.tier === 'pro' && <span className="pricing-current-tag">{t('Active', '当前方案')}</span>}
          </div>
          <p className="pricing-card-desc">
            {t(
              'Built for cross-border operators, brand managers, and analysts running daily competitor & voice-of-customer intelligence.',
              '面向跨境运营、选品经理与品牌洞察团队，提供 10 倍日产能、小时级监测与高频 Agent 协作。',
            )}
          </p>
          <div className="pricing-price-block">
            <span className="pricing-price-amount">¥{proMonthlyPrice}</span>
            <span className="pricing-price-unit">{t('/ month', '/ 月')}</span>
          </div>
          <p className="pricing-price-sub">
            {isYearly
              ? t('Billed ¥648 yearly (save ¥168 / yr)', '按年计费 ¥648/年 · 较月付省 ¥168')
              : t('Or ¥54/mo billed yearly (save 20%)', '切换年付可享 ¥54/月（立省 20%）')}
          </p>

          <button
            type="button"
            className="ds-btn ds-btn--brand pricing-card-cta"
            onClick={() => openCheckout('pro')}
          >
            <Zap size={14} />
            <span>
              {plan?.tier === 'pro' && !plan.expiresAt
                ? t('Manage Pro Subscription', '查看当前 Pro 权益')
                : plan?.renewalRequestedAt
                  ? t('View Pending Upgrade Request', '查看待核准升级申请')
                  : plan?.tier === 'pro'
                    ? t('Renew Pro Plan', '续期 Pro 专业版')
                    : t('Upgrade to Pro', '升级至 Pro 专业版')}
            </span>
          </button>

          <div className="pricing-quota-pills">
            <div className="pricing-quota-pill">
              <span>{t('Daily Reports', '每日报告')}</span>
              <strong>{proSpec.limits.dailyReports} 份 / 日（10×）</strong>
            </div>
            <div className="pricing-quota-pill">
              <span>{t('Assistant', '智能助手')}</span>
              <strong>{proSpec.limits.dailyAssistant} 次 / 日（10×）</strong>
            </div>
            <div className="pricing-quota-pill">
              <span>{t('Schedules', '定时计划')}</span>
              <strong>{proSpec.limits.maxSchedules} 个 · {duration(proSpec.limits.minMinutes)}</strong>
            </div>
            <div className="pricing-quota-pill">
              <span>{t('Sample Cap', '单次样本')}</span>
              <strong>{proSpec.workspace.maxBatchLimit.toLocaleString()} 条</strong>
            </div>
          </div>

          <ul className="pricing-feature-list">
            <li><Check size={15} /><span>包含 Free 全部能力，核心研究与 AI 配额全面提升 <strong>10 倍</strong></span></li>
            <li><Check size={15} /><span>支持 {proSpec.workspace.maxProjects} 个研究项目、{proSpec.workspace.maxLookbackDays} 天实时采集回溯与自选采集通道</span></li>
            <li><Check size={15} /><span>解锁<strong>小时级（60 分钟）</strong>舆情定时监测与每日 {proSpec.limits.dailyEmails} 封邮件自动投递</span></li>
            <li><Check size={15} /><span>每日 {proSpec.limits.dailyMcpWrites} 次个人 MCP 写入，高频联动 Claude / Cursor 自动化研究</span></li>
          </ul>
        </article>

        {/* Team / Enterprise */}
        <article className="pricing-card">
          <div className="pricing-card-head">
            <h2 className="pricing-card-title">{t('Team · Enterprise', 'Team · 团队定制版')}</h2>
            <span className="pricing-current-tag" style={{ background: 'var(--paper-2)', color: 'var(--muted)', borderColor: 'var(--wb-border)' }}>
              {t('5+ Seats', '5 席位起')}
            </span>
          </div>
          <p className="pricing-card-desc">
            {t(
              'For multi-brand cross-border teams requiring group quota governance, RBAC, MFA, and private historical archives.',
              '面向多品牌大卖与咨询机构，提供分组批量授权、权限审计、独立预算护栏与私有归档库部署。',
            )}
          </p>
          <div className="pricing-price-block">
            <span className="pricing-price-amount">¥{teamMonthlyPrice}</span>
            <span className="pricing-price-unit">{t('/ mo · 5 seats', '/ 月起（含 5 席）')}</span>
          </div>
          <p className="pricing-price-sub">
            {isYearly
              ? t('Annual contract · Custom seat & archive expansion', '年付方案 · 支持按需增购席位与私有历史归档')
              : t('Flexible team seats · Dedicated onboarding', '支持团队分组配额统一管理与专属上手支持')}
          </p>

          <button
            type="button"
            className="ds-btn pricing-card-cta"
            onClick={() => openCheckout('team')}
          >
            <Building2 size={14} />
            <span>{t('Request Team Plan', '预约团队定制方案')}</span>
          </button>

          <div className="pricing-quota-pills">
            <div className="pricing-quota-pill">
              <span>{t('Group Quotas', '分组配额')}</span>
              <strong>自定义全维上限</strong>
            </div>
            <div className="pricing-quota-pill">
              <span>{t('Exceptions', '成员例外')}</span>
              <strong>支持按人临时扩容</strong>
            </div>
            <div className="pricing-quota-pill">
              <span>{t('Security', '权限安全')}</span>
              <strong>RBAC + MFA 审计</strong>
            </div>
            <div className="pricing-quota-pill">
              <span>{t('Archive', '历史归档')}</span>
              <strong>私有 DuckDB/R4</strong>
            </div>
          </div>

          <ul className="pricing-feature-list">
            <li><Check size={15} /><span>支持按店铺或业务线创建团队分组，批量下发与续期管理成员权益</span></li>
            <li><Check size={15} /><span>大促或选品高峰期支持为重点运营配置限时个人扩容配额</span></li>
            <li><Check size={15} /><span>独立大模型与采集 API 凭证加密托管、密钥轮换与预算熔断护栏</span></li>
            <li><Check size={15} /><span>支持私有化部署、专属历史买家归档库扩容与全站操作审计追踪</span></li>
          </ul>
        </article>
      </section>

      {/* 3. Full Capability & Quota Comparison Matrix */}
      <section className="pricing-section" aria-label={t('Feature comparison matrix', '完整功能与权益对比')}>
        <div className="pricing-section-head">
          <h2>{t('Complete Capability & Entitlement Matrix', '完整能力与配额权益对比')}</h2>
          <p>
            {t(
              'Every quota figure below is synced directly from the live platform entitlement policy engine.',
              '下表中的全部定量配额均实时同步自平台订阅策略引擎，与工作台实际拦截和放行规则完全一致。',
            )}
          </p>
        </div>

        <div className="pricing-matrix-wrap">
          <table className="pricing-matrix">
            <thead>
              <tr>
                <th style={{ width: '40%' }}>{t('Capability Dimension', '能力维度')}</th>
                <th style={{ width: '20%' }}>Free</th>
                <th style={{ width: '20%' }} className="col-pro">Pro</th>
                <th style={{ width: '20%' }}>Team</th>
              </tr>
            </thead>
            <tbody>
              {matrixGroups.map((section) => (
                <FragmentGroup key={section.group} group={section.group} rows={section.rows} renderCell={renderMatrixCell} />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Cross-Border E-Commerce ROI Calculator */}
      <section className="pricing-section" aria-label={t('Cross-border research ROI calculator', '跨境调研 ROI 测算器')}>
        <div className="pricing-section-head">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Calculator size={21} style={{ color: 'var(--brand)' }} />
            <span>{t('Cross-Border Research ROI Estimator', '跨境电商选品与竞品调研 ROI 测算')}</span>
          </h2>
          <p>
            {t(
              'Compare traditional manual multi-platform market research against SIFTLINE automated exploration and grounded reporting.',
              '结合您的月度调研频次与团队规模，对比「传统人工跨平台扒帖整理」与「SIFTLINE 自动化探索 + AI 证据报告」的月度综合成本。',
            )}
          </p>
        </div>

        <div className="pricing-roi-card">
          <div className="pricing-roi-inputs">
            <div className="pricing-slider-group">
              <label htmlFor="roi-studies">
                <span>{t('Monthly product / competitor studies', '每月选品 / 竞品深度调研次数')}</span>
                <strong>{monthlyStudies} 次 / 月</strong>
              </label>
              <input
                id="roi-studies"
                type="range"
                min={4}
                max={40}
                step={2}
                value={monthlyStudies}
                onChange={(e) => setMonthlyStudies(Number(e.target.value))}
              />
              <p className="pricing-slider-hint">
                {t('Traditional baseline: ~1.5 analyst-days (¥900) per multi-platform study.', '参考口径：传统人工跨 Reddit/X/行业媒体整理与出报告平均约 1.5 人天（折合 ¥900/次）。')}
              </p>
            </div>

            <div className="pricing-slider-group">
              <label htmlFor="roi-seats">
                <span>{t('Analysts / Operators on team', '使用平台的选品 / 运营成员人数')}</span>
                <strong>{teamSeats} 人</strong>
              </label>
              <input
                id="roi-seats"
                type="range"
                min={1}
                max={15}
                step={1}
                value={teamSeats}
                onChange={(e) => setTeamSeats(Number(e.target.value))}
              />
              <p className="pricing-slider-hint">
                {teamSeats >= 4
                  ? t('Recommended: Team plan (5-seat bundle gives lower per-seat cost).', '当前规模建议选择 Team 团队版，人均席位成本更低且支持统一权限治理。')
                  : t('Recommended: Pro plan per active operator.', '当前规模建议按核心运营人员配置 Pro 专业版。')}
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--muted)' }}>
              <ShieldCheck size={15} style={{ color: 'var(--brand)', flexShrink: 0 }} />
              <span>
                {t(
                  'Built-in LLM token guardrails keep marginal AI writing cost around ¥1–3 per grounded report.',
                  '平台内置 Token 预算护栏与按需 AI 写作开关，单份深度报告边际算力成本可稳定控制在 ¥1–3 元。',
                )}
              </span>
            </div>
          </div>

          <div className="pricing-roi-results">
            <div className="pricing-roi-kpi is-highlight">
              <span>{t('Estimated Monthly Cost Savings', '预计每月节省调研综合成本')}</span>
              <strong>¥{monthlySavings.toLocaleString()} / 月</strong>
              <small>
                预计投入产出比约 <b>{roiMultiple}×</b> · 每月为团队释放约 <b>{hoursSaved} 小时</b> 高价值决策时间
              </small>
            </div>
            <div className="pricing-roi-kpi">
              <span>{t('Traditional Manual Cost', '传统人工/外包月成本')}</span>
              <strong>¥{traditionalMonthlyCost.toLocaleString()}</strong>
              <small>{monthlyStudies} 次 × ¥900 / 次基准</small>
            </div>
            <div className="pricing-roi-kpi">
              <span>{t('SIFTLINE Plan + AI Cost', 'SIFTLINE 订阅 + 算力估算')}</span>
              <strong>¥{siftlineTotalCost.toLocaleString()}</strong>
              <small>订阅 ¥{recommendedSiftlineSub.toLocaleString()} + AI 算力约 ¥{estimatedAiMarginalCost}</small>
            </div>
          </div>
        </div>
      </section>

      {/* 5. FAQ */}
      <section className="pricing-section" aria-label={t('Frequently asked questions', '常见问题')}>
        <div className="pricing-section-head">
          <h2>{t('Frequently Asked Questions', '订阅与商业化常见问题')}</h2>
        </div>

        <div className="pricing-faq-list">
          <details className="pricing-faq-item" open>
            <summary>模拟升级提交后，账号权益如何真正生效？</summary>
            <p>
              本系统采用“模拟结算前台 + 真实工作区审批后台”的闭环设计：用户提交升级申请后，请求会实时写入后台待审批队列并记录操作审计日志；工作区所有者（Owner）在「设置 → 成员与权限」即可看到待处理申请，一键开通 Pro 或授予试用期，全部选品研究与协作配额立即动态生效。
            </p>
          </details>
          <details className="pricing-faq-item">
            <summary>AI 报告生成的模型费用如何计费与防超支？</summary>
            <p>
              平台支持工作区配置自有大模型 API 凭证（BYOK，如 DeepSeek / OpenAI / OpenRouter）并加密存储；在「创建报告」第 3 步提交前会直接展示预计 Token 消耗、算力费用区间与今日剩余配额，同时支持一键关闭 AI 写作以零模型费用生成结构化证据简报。
            </p>
          </details>
          <details className="pricing-faq-item">
            <summary>Pro 到期降级回 Free 后，我之前生成的报告和研究项目会丢失吗？</summary>
            <p>
              不会丢失。所有历史生成的报告、研究快照、收藏证据和笔记均按原访问权限完整保留。若启用的定时计划数量超过 Free 上限，超额计划会在触发时自动安全暂停，续期后可随时一键恢复。
            </p>
          </details>
          <details className="pricing-faq-item">
            <summary>个人 MCP 额度如何计算？只读查询会扣额度吗？</summary>
            <p>
              个人 MCP 仅对触发研究/写入类操作（如发起探索、保存资产等）计入每日写入配额，且相同请求自动幂等去重，只计一次；普通只读检索报告和查询资讯不消耗写入额度。
            </p>
          </details>
        </div>
      </section>

      <UpgradeCheckoutDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        actor={actor}
        plan={plan}
        publicPlans={plans}
        billingCycle={billingCycle}
        selectedTier={selectedTier}
        onOpenAuth={onOpenAuth}
        onNavigate={onNavigate}
      />
    </div>
  );
}

function FragmentGroup({
  group,
  rows,
  renderCell,
}: {
  group: string;
  rows: Array<{ name: string; free: string | boolean; pro: string | boolean; team: string | boolean }>;
  renderCell: (v: string | boolean) => React.ReactNode;
}) {
  return (
    <>
      <tr className="group-row">
        <td colSpan={4}>{group}</td>
      </tr>
      {rows.map((row) => (
        <tr key={row.name}>
          <th>{row.name}</th>
          <td>{renderCell(row.free)}</td>
          <td className="col-pro">{renderCell(row.pro)}</td>
          <td>{renderCell(row.team)}</td>
        </tr>
      ))}
    </>
  );
}
