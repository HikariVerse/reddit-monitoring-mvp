import '../styles/management.css';
import { PageHeader } from '@/components/ui/page-layout';
import { Subscription } from '../components/Subscription';
import { SubscriptionAdmin } from '../components/SubscriptionAdmin';
import { useState } from 'react';
import { Invitations, MachineKeys, MemberRoles } from '../components/AccessSettings';
import { AccessDestinations } from '../components/AccessDestinations';
import {
  Layers,
  LogOut,
  Palette,
  RotateCcw,
  Shield,
  Sparkles,
  Terminal,
  User,
  Users,
} from 'lucide-react';
import { apiClient } from '../api/client';
import {
  formatApiError,
  useAccessAuditQuery,
  useBudgetsQuery,
  useCapabilitiesQuery,
  useLogoutMutation,
  useSourcesQuery,
  useSessionQuery,
  useUsersQuery,
} from '../api/hooks';
import { BrowserSessionsCard } from '../components/BrowserSessionsCard';
import { AccountEmailStart, AccountPasswordForm } from '../components/AccountEmail';
import { MfaSecurityCard } from '../components/AdministratorMfa';
import { SiftlineLogo } from '../components/BrandMark';
import { ViewerForbiddenCard } from '../components/InlineMfaStepUp';
import { QuotasManagementView } from '../components/QuotasManagementView';
import { useLogo } from '../components/brandContext';
import { useTheme } from '../components/themeContext';
import { type Actor } from '../contracts/api';
import { useI18n } from '../i18n/translations';


type SettingsTab = 'account' | 'quota' | 'members' | 'keys' | 'brand';

function getSettingsTabLabel(tab: SettingsTab, t: (en: string, zh: string) => string): string {
  const labels: Record<SettingsTab, string> = {
    quota: t('My Quotas & Capabilities', '我的配额与可用能力'),
    members: t('Members & Invites', '成员与权限'),
    keys: t('Machine API Keys', '机器 API 密钥'),
    brand: t('Brand Mark & Skin', '品牌标识与皮肤'),
    account: t('Account & RBAC', '当前账户与角色'),
  };
  return labels[tab];
}

function ActiveAccountColumn({
  actor,
  canManage,
  sessionMfaActive,
  siteKey,
  onDiag,
  t,
}: {
  actor: Actor;
  canManage: boolean;
  sessionMfaActive: boolean;
  siteKey?: string;
  onDiag: (msg: string) => void;
  t: (en: string, zh: string) => string;
}) {
  return (
    <div className="c5">
      <div className="ds-card">
        <div className="ds-card-hd">
          <div>
            <div className="ds-card-title"><User size={14} /><span>{t('Active Session', '当前会话身份')}</span></div>
            <div className="ds-card-sub">{t('Authenticated workspace session', '当前已登录工作台账户')}</div>
          </div>
        </div>
        <div className="ds-card-bd">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
            <span className="u-avatar" style={{ width: 44, height: 44, fontSize: 14, flexShrink: 0 }}>
              {actor.email.slice(0, 2).toUpperCase()}
            </span>
            <div style={{ minWidth: 0, flex: '1 1 160px' }}>
              <div style={{ fontSize: 15, fontWeight: 650, overflowWrap: 'anywhere' }}>{actor.email}</div>
              <div style={{ fontSize: 11, color: 'var(--faint)', fontFamily: 'var(--font-mono)', overflowWrap: 'anywhere' }}>{actor.userId}</div>
            </div>
            <span className="tag tag--lilac" style={{ marginLeft: 'auto', flexShrink: 0 }}>{actor.role}</span>
          </div>

          <div style={{ display: 'grid', gap: 2 }}>
            {[
              [t('Client Kind', '客户端类型'), actor.clientKind],
              [t('Product Plan Tier', '产品权益层级'), actor.planTier ?? 'free'],
              [t('Session ID', '会话 ID'), actor.sessionId],
              [t('Allowed sources', '可访问来源'), actor.allowedSourceIds
                ? actor.allowedSourceIds.join(', ') || t('No sources granted', '暂未授权来源')
                : t('All sources allowed by your role', '角色权限内的全部来源')],
            ].map(([k, v]) => (
              <div key={k} className="toggle-line" style={{ borderBottom: '1px solid var(--ds-border-soft)' }}>
                <span>{k}</span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--ds-text-meta)', color: 'var(--muted)' }}>{v}</span>
              </div>
            ))}
          </div>
        </div>
        {canManage && (
          <div className="ds-card-ft">
            <button
              type="button"
              onClick={async () => {
                try {
                  const spec = await apiClient.getOpenApiSummary();
                  onDiag(`OpenAPI ${String(spec.openapi || '3.0')}: ${JSON.stringify(spec.info || {})}`);
                } catch (err) {
                  onDiag(formatApiError(err));
                }
              }}
            >
              {t('Inspect API Reference →', '查看接口文档 →')}
            </button>
          </div>
        )}
      </div>
      <BrowserSessionsCard userId={actor.userId} />
      {sessionMfaActive && <MfaSecurityCard />}
      <section className="ds-card" style={{ marginTop: 12 }}>
        <div className="ds-card-bd">
          <h2 className="ds-card-title">{t('Email verification & password', '账户邮箱验证与密码安全')}</h2>
          {siteKey ? (
            <>
              <AccountEmailStart siteKey={siteKey} purpose="verify" />
              {actor.role === 'viewer' ? (
                <AccountPasswordForm />
              ) : (
                <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 12, marginBottom: 0 }}>
                  {t(
                    'Privileged accounts (Owner / Admin) must update passwords through the administrator recovery workflow.',
                    '所有者与管理员账号受特权安全策略保护，需通过管理员运维/恢复流程修改登录密码。',
                  )}
                </p>
              )}
            </>
          ) : (
            <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 0 }}>
              {t(
                'Self-service email verification and password change require account email / Turnstile to be enabled on this deployment.',
                '当前部署未启用账户邮件与人机校验服务，暂不支持在线自助验证邮箱或修改密码；请联系系统管理员处理。',
              )}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function DiagBanner({ msg }: { msg: string | null }) {
  if (!msg) return null;
  return (
    <div className="wb-alert wb-alert--info" style={{ marginBottom: 14, fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
      {msg}
    </div>
  );
}

function BearerSnippetCard({ t }: { t: (en: string, zh: string) => string }) {
  return (
    <div className="c4">
      <div className="ds-card">
        <div className="ds-card-hd">
          <div>
            <div className="ds-card-title"><Terminal size={14} /><span>{t('Bearer Auth Snippet', '服务端接入示例')}</span></div>
            <div className="ds-card-sub">Authorization: Bearer &lt;token&gt;</div>
          </div>
        </div>
        <div className="ds-card-bd">
          <pre style={{ margin: 0, fontFamily: 'var(--font-mono)', fontSize: 10.5, lineHeight: 1.75, background: '#fbfcf7', border: '1px solid var(--line)', borderRadius: 6, padding: 10, overflowX: 'auto' }}>
{`curl ${window.location.origin}/api/v1/content \\
  -H "Authorization: Bearer $KEY" \\
  -G --data-urlencode "query=pricing"`}
          </pre>
          <p style={{ fontSize: 10.5, color: 'var(--faint)', marginTop: 10, lineHeight: 1.6 }}>
            {t('Never embed machine tokens in frontend code. Browser sessions use cookie auth cleanly.', '严禁将机器密钥放入前端或 localStorage；浏览器一律走同源会话 Cookie。')}
          </p>
        </div>
      </div>
    </div>
  );
}

function AccessAuditPanel({ events, t }: { events?: { id: string; createdAt: string; action: string; resourceId: string | null; actorEmail: string | null }[]; t: (en: string, zh: string) => string }) {
  if (!events?.length) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 6, color: 'var(--muted)' }}>
        {t('Recent Security & Credential Audit (no plaintext secrets)', '近期安全与密钥审计日志（零明文）')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 160, overflowY: 'auto' }}>
        {events.slice(0, 10).map((ev) => (
          <div key={ev.id} style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--muted)', padding: '4px 8px', background: '#fbfcf7', borderRadius: 4, border: '1px solid var(--line)' }}>
            {ev.createdAt.slice(0, 19).replace('T', ' ')} · {ev.action} · {ev.resourceId ?? '-'} · {ev.actorEmail ?? 'system'}
          </div>
        ))}
      </div>
    </div>
  );
}

function RbacMatrixCard({ actorRole, t }: { actorRole: Actor['role']; t: (en: string, zh: string) => string }) {
  return (
    <div className="ds-card">
      <div className="ds-card-hd">
        <div>
          <div className="ds-card-title"><Shield size={14} /><span>{t('RBAC Role Matrix', '角色权限矩阵')}</span></div>
          <div className="ds-card-sub">{t('owner issues admin/viewer invites; admin issues viewer only', 'owner 可邀请 admin 与 viewer；admin 仅能邀请 viewer')}</div>
        </div>
      </div>
      <div className="ds-card-bd">
        {([
          ['owner', t('Full operational + governance access, can invite admin and viewer', '全部读写与治理权限，可邀请 admin / viewer')],
          ['admin', t('Full operational writes & budgets, cannot issue admin invite', '除邀请 admin 外与 owner 等价，可建源、配额与项目管理')],
          ['viewer', t('Read-only across projects/sources/content; full personal workspace', '来源 / 项目 / 内容只读；个人工作区（查询/批注）完全可读写')],
        ] as const).map(([r, desc]) => (
          <div key={r} className="toggle-line" style={{ borderBottom: '1px solid var(--ds-border-soft)', alignItems: 'flex-start' }}>
            <span>
              <b style={{ color: 'var(--ink)' }}>{r}</b>
              <small>{desc}</small>
            </span>
            {actorRole === r ? (
              <span className="chip-state active">{t('Current', '当前角色')}</span>
            ) : (
              <span className="tag tag--line" style={{ height: 19, fontSize: 9.5 }}>{t('Role', '内置角色')}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function BrandSettingsTab({ lang, t }: { lang: string; t: (en: string, zh: string) => string }) {
  const { activeLogo, setActiveIdx, setSwitcherOpen } = useLogo();
  const { palette, setStudioOpen } = useTheme();
  return (
    <div className="ds-grid">
      <div className="c6">
        <div className="ds-card">
          <div className="ds-card-hd">
            <div>
              <div className="ds-card-title"><Sparkles size={14} /><span>{t('SIFTLINE Logo System (30 Concepts)', 'SIFTLINE 品牌标识（30 套 SVG 候选）')}</span></div>
              <div className="ds-card-sub">{t('From brand specification document, live-synced across all surfaces', '来自《新原型设计语言定义稿》，实时同步全站顶栏、登录页与工作台')}</div>
            </div>
          </div>
          <div className="ds-card-bd">
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: 14, borderRadius: 7, border: '1px solid var(--line)', background: 'linear-gradient(150deg, var(--wb-tint, #f1edfb), var(--wb-teal-tint, #eef6f3))' }}>
              <SiftlineLogo size={50} fontSize={26} />
              <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
                <div style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--faint)' }}>ACTIVE MARK</div>
                <b style={{ fontSize: 12.5 }}>{activeLogo.num} / {activeLogo.name}</b>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="button" className="ds-btn" onClick={() => setSwitcherOpen(true)}>
                <Sparkles size={13} /> {t('Open 30-Logo Studio', '打开 30 套标识浏览器')}
              </button>
              <button type="button" className="ds-btn ds-btn--ghost" onClick={() => setActiveIdx(0)}>
                <RotateCcw size={13} /> {t('Reset Default', '恢复默认')}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="c6">
        <div className="ds-card">
          <div className="ds-card-hd">
            <div>
              <div className="ds-card-title"><Palette size={14} /><span>{t('Active Interface Color Skin', '工作台界面配色皮肤')}</span></div>
              <div className="ds-card-sub">{lang === 'zh' ? palette.nameZh : palette.nameEn} · {palette.hasGradient ? t('Gradient', '渐变版') : t('Flat Solid', '纯色版')}</div>
            </div>
          </div>
          <div className="ds-card-bd">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {[
                [palette.ink, 'Ink'],
                [palette.accent, 'Accent'],
                [palette.accentDeep, 'Deep'],
                [palette.accent2, 'Secondary'],
                [palette.heroTop, 'Tint'],
              ].map(([hex, labelName]) => (
                <div key={labelName} style={{ width: 64 }}>
                  <div style={{ height: 36, borderRadius: 5, background: hex, border: '1px solid rgba(0,0,0,0.1)' }} />
                  <div style={{ fontSize: 'var(--ds-text-meta)', color: 'var(--faint)', marginTop: 3 }}>{labelName}</div>
                </div>
              ))}
            </div>
            <button type="button" className="ds-btn ds-btn--brand" onClick={() => setStudioOpen(true)}>
              <Layers size={13} /> {t('Switch Skin Preset (17 Themes + Custom)', '切换 17 套预置皮肤与自定义调色')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SettingsPage({
  actor,
  initialQueryString = '',
  onNavigate,
}: {
  actor: Actor;
  initialQueryString?: string;
  onNavigate?: (path: string) => void;
}) {
  const { lang, t } = useI18n();
  const canManage = actor.clientKind === 'browser' && actor.role !== 'viewer';

  const sp = new URLSearchParams(initialQueryString);
  const rawTab = sp.get('tab');
  const tab: SettingsTab =
    rawTab === 'quota' || rawTab === 'keys' || rawTab === 'members' || rawTab === 'brand' || rawTab === 'account'
      ? rawTab
      : 'account';
  const tabLabel = getSettingsTabLabel(tab, t);

  const sourcesQuery = useSourcesQuery(canManage && tab === 'quota');
  const budgetsQuery = useBudgetsQuery(canManage && tab === 'quota');
  const capsQuery = useCapabilitiesQuery(canManage && tab === 'quota');
  const usersQuery = useUsersQuery(canManage && tab === 'members');
  const auditQuery = useAccessAuditQuery(canManage && tab === 'members');
  const logoutMut = useLogoutMutation();
  const session = useSessionQuery().data;
  const siteKey = session?.turnstileSiteKey;
  const sources = sourcesQuery.data?.sources || [];
  const [diagOutput, setDiagOutput] = useState<string | null>(null);

  return (
    <div className="ds-page management-page settings-page">
      <div className="crumb">
        <button type="button" onClick={() => onNavigate?.('/settings?tab=account')}>
          {t('Account & Settings', '账户与设置')}
        </button>
        <span>/</span>
        <b>{tabLabel}</b>
      </div>

      <PageHeader
        title={tab === 'quota'
                ? t('My Entitlements & Usage', '我的权益与用量')
                : tab === 'members'
                  ? t('Team Members & Access', '团队成员与权限')
                  : tab === 'keys'
                    ? t('Machine API Keys', '机器 API 密钥')
                    : tab === 'brand'
                      ? t('Brand Mark & Skin Studio', '品牌标志与皮肤外观')
                      : t('Account & Session Security', '账户与会话安全')}
        meta={<span className="tag tag--lilac">{actor.role}</span>}
        description={tab === 'quota'
              ? t(
                  'Personal request/resource usage, UTC reset schedule, and active collection entitlements.',
                  '个人请求与资源用量、UTC 重置时间及当前生效的采集权益。',
                )
              : tab === 'members'
                ? t(
                    'Manage team roles, invitations and subscriptions separately.',
                    '分别管理成员角色、邀请和订阅。调整套餐不改变角色或来源权限。',
                  )
                : tab === 'keys'
                  ? t(
                      'Authorize a server to call SIFTLINE. Set its scopes, sources and expiry.',
                      '供服务器调用 SIFTLINE 接口。为每个服务单独选择作用域、来源和有效期。',
                    )
                  : tab === 'brand'
                    ? t(
                        'Customize SIFTLINE logo marks (30 presets) and interface color themes (17 presets).',
                        '自定义 SIFTLINE 品牌标志（30 款）与界面配色皮肤（17 套预设）。',
                      )
                    : t(
                        'Current browser session, MFA status, role boundaries, and sign-out controls.',
                        '当前浏览器会话、MFA 多因素状态、角色权限边界与退出登录。',
                      )}
      />

      <DiagBanner msg={diagOutput} />
      {(tab==='keys' || tab==='quota') && <AccessDestinations active={tab} admin={canManage} onNavigate={onNavigate}/>}

      {tab === 'account' && (
        <div className="ds-grid">
          <ActiveAccountColumn
            actor={actor}
            canManage={canManage}
            sessionMfaActive={Boolean(session?.mfaActive)}
            siteKey={siteKey}
            onDiag={setDiagOutput}
            t={t}
          />

          <div className="c7">
            <RbacMatrixCard actorRole={actor.role} t={t} />

            {/* 会话级破坏性动作独立成区，与页面头的普通操作分隔 */}
            <section className="ds-card settings-danger-zone">
              <div className="ds-card-hd">
                <div>
                  <div className="ds-card-title">
                    <LogOut size={14} aria-hidden="true" />
                    <span>{t('Sign out of this browser', '退出当前浏览器会话')}</span>
                  </div>
                  <div className="ds-card-sub">
                    {t(
                      'Ends the current session on this browser only. Saved studies, reports and keys are not affected.',
                      '仅结束当前浏览器上的登录会话；已保存的研究、报告与密钥不受影响。',
                    )}
                  </div>
                </div>
              </div>
              <div className="ds-card-ft">
                <button
                  type="button"
                  className="ds-btn ds-btn--danger"
                  disabled={logoutMut.isPending}
                  onClick={() => logoutMut.mutate()}
                >
                  <LogOut size={13} aria-hidden="true" />
                  <span>{logoutMut.isPending ? t('Signing out…', '正在退出…') : t('Sign Out', '退出登录')}</span>
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === 'quota' && <Subscription userId={actor.userId}/>}
      {tab === 'quota' && (
        <QuotasManagementView
          actor={actor}
          budgets={budgetsQuery.data?.budgets ?? []}
          budgetError={budgetsQuery.error instanceof Error ? budgetsQuery.error : null}
          budgetsPending={canManage && budgetsQuery.isPending}
          providers={capsQuery.data?.providers ?? []}
          sources={sources}
          onEditBudget={() => onNavigate?.('/sources?tab=budgets')}
          forcePersonalView={true}
          onNavigate={onNavigate}
        />
      )}

      {!canManage && (tab === 'members' || tab === 'keys') && (
        <ViewerForbiddenCard onNavigate={(path) => onNavigate?.(path)} />
      )}

      {canManage && tab === 'members' && (
        <div className="ds-grid">
          <div className="c7">
            <div className="ds-card">
              <div className="ds-card-hd">
                <div>
                  <div className="ds-card-title"><Users size={14} /><span>{t('Members & Access Control', '成员列表与权限边界')}</span></div>
                  <div className="ds-card-sub">{t('System role (owner/admin/viewer) is distinct from product plan tier (free/pro)', '系统角色与产品权益层级 (free/pro) 分离管理')}</div>
                </div>
              </div>
              <div className="ds-card-bd" style={{ paddingTop: 4 }}>
                {canManage && usersQuery.data?.users ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <SubscriptionAdmin users={usersQuery.data.users} owner={actor.role === 'owner'}/>
                    <MemberRoles key={actor.sessionId+actor.role} users={usersQuery.data.users} actor={actor} onNavigate={onNavigate}/>
                  </div>
                ) : usersQuery.error ? <p role="alert">{formatApiError(usersQuery.error)}</p> :
                  <p role="status">{t('Loading members…','正在加载成员…')}</p>}
                {canManage && <AccessAuditPanel events={auditQuery.data?.events} t={t} />}
              </div>
            </div>
          </div>

          <div className="c5">
            <Invitations key={actor.sessionId+actor.role} actor={actor} emailRequired={Boolean(siteKey)}/>
          </div>
        </div>
      )}

      {canManage && tab === 'keys' && (
        <div className="ds-grid">
          <div className="c8">
            <MachineKeys key={actor.sessionId+actor.role+initialQueryString} actor={actor} archiveId={sp.get('archiveSource')}/>
          </div>
          <BearerSnippetCard t={t} />
        </div>
      )}

      {tab === 'brand' && <BrandSettingsTab lang={lang} t={t} />}
    </div>
  );
}
