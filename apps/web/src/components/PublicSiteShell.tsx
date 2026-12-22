import React, { useState } from 'react';
import { ArrowUpRight, Globe, LogIn, Menu, RefreshCw, User, X } from 'lucide-react';
import type { Actor } from '../contracts/api';
import { useI18n } from '../i18n/translations';
import { SiftlineLogo } from './BrandMark';
import { EditorialFooter } from './EditorialFooter';

export type PublicRoute = '/' | '/focus' | '/product' | '/ai' | '/pricing' | '/simulator' | '/docs' | '__not_found__';

interface PublicSiteShellProps {
  actor: Actor | null;
  route: PublicRoute;
  onAsk: () => void;
  onNavigate: (path: string) => void;
  onOpenAuth: (tab?: 'login' | 'register', reason?: string, pendingTarget?: string) => void;
  onSwitchAccount: () => void;
  onOpenWorkbench: (targetPath?: string) => void;
  switchingAccount?: boolean;
  children: React.ReactNode;
}

export function PublicSiteShell({
  actor,
  route,
  onAsk,
  onNavigate,
  onOpenAuth,
  onSwitchAccount,
  onOpenWorkbench,
  switchingAccount = false,
  children,
}: PublicSiteShellProps) {
  const { lang, setLang, t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: Array<{ path: Exclude<PublicRoute, '__not_found__' | '/product'> | '/content'; label: string; match?: PublicRoute[] }> = [
    { path: '/', label: t('Product', '产品介绍'), match: ['/', '/product'] },
    { path: '/simulator', label: t('Profit Simulator', '利润沙盘'), match: ['/simulator'] },
    { path: '/content', label: t('Buyer Research', '选品调研') },
    { path: '/focus', label: t('Market Pulse', '行业聚焦'), match: ['/focus', '/ai'] },
    { path: '/pricing', label: t('Plans & ROI', '商业方案'), match: ['/pricing'] },
    { path: '/docs', label: t('Guide', '实战指南'), match: ['/docs'] },
  ];

  const isNavActive = (item: (typeof navItems)[number]) =>
    item.match ? item.match.includes(route) : route === item.path;

  const go = (path: string) => {
    setMobileOpen(false);
    onNavigate(path);
  };

  return (
    <div className="ps-root">
      <header className="ps-header">
        <div className="ps-header-inner">
          <button
            type="button"
            className="ps-brand"
            onClick={() => go('/')}
            aria-label={t('SIFTLINE Home', 'SIFTLINE 首页')}
          >
            <SiftlineLogo size={28} fontSize={20} />
          </button>

          <nav className="ps-nav" aria-label={t('Public navigation', '公开导航')}>
            {navItems.map((item) => (
              <button
                key={item.path}
                type="button"
                className={`ps-nav-link ${isNavActive(item) ? 'is-active' : ''}`}
                aria-current={isNavActive(item) ? 'page' : undefined}
                onClick={() => go(item.path)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="ps-actions"><button className="ps-lang-btn" onClick={onAsk}>{t('Ask','问助手')}</button>
            <button
              type="button"
              className="ps-lang-btn"
              onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
              title={t('Switch Language', '切换语言')}
            >
              <Globe size={13} />
              <span>{lang === 'en' ? '中文' : 'English'}</span>
            </button>

            {actor ? (
              <>
                <span className="ps-account-chip" title={`${actor.email} (${actor.role})`}>
                  <User size={12} />
                  <span>{actor.email}</span>
                </span>
                <button
                  type="button"
                  className="sr-btn sr-btn--outline sr-btn--sm"
                  disabled={switchingAccount}
                  onClick={onSwitchAccount}
                >
                  <RefreshCw size={12} />
                  <span>{switchingAccount ? t('Switching...', '切换中…') : t('Switch Account', '切换账号')}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="sr-btn sr-btn--outline sr-btn--sm"
                onClick={() => onOpenAuth('login', undefined, '/projects')}
              >
                <LogIn size={13} />
                <span>{t('Sign In', '登录')}</span>
              </button>
            )}

            <button
              type="button"
              className="sr-btn sr-btn--dark sr-btn--sm"
              onClick={() => onOpenWorkbench('/reports')}
            >
              <span>{t('Open Workbench', '打开工作台')}</span>
              <ArrowUpRight size={13} />
            </button>
          </div>

          <button
            type="button"
            className="ps-mobile-toggle"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={t('Toggle menu', '展开菜单')}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>

        <div className={`ps-mobile-menu ${mobileOpen ? 'is-open' : ''}`}>
          <nav className="ps-mobile-nav" aria-label={t('Mobile navigation', '移动端公开导航')}>
            {navItems.map((item) => (
              <button
                key={item.path}
                type="button"
                className={`ps-nav-link ${isNavActive(item) ? 'is-active' : ''}`}
                aria-current={isNavActive(item) ? 'page' : undefined}
                onClick={() => go(item.path)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="ps-mobile-actions"><button className="ps-lang-btn" onClick={()=>{setMobileOpen(false);onAsk()}}>{t('Ask','问助手')}</button>
            <button
              type="button"
              className="ps-lang-btn"
              onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
            >
              <Globe size={13} />
              <span>{lang === 'en' ? '中文' : 'English'}</span>
            </button>
            {actor ? (
              <button
                type="button"
                className="sr-btn sr-btn--outline sr-btn--sm"
                disabled={switchingAccount}
                onClick={() => {
                  setMobileOpen(false);
                  onSwitchAccount();
                }}
              >
                {t('Switch Account', '切换账号')} ({actor.email.split('@')[0]})
              </button>
            ) : (
              <button
                type="button"
                className="sr-btn sr-btn--outline sr-btn--sm"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenAuth('login', undefined, '/projects');
                }}
              >
                {t('Sign In', '登录')}
              </button>
            )}
            <button
              type="button"
              className="sr-btn sr-btn--dark sr-btn--sm"
              onClick={() => {
                setMobileOpen(false);
                onOpenWorkbench('/reports');
              }}
            >
              {t('Open Workbench', '打开工作台')}
            </button>
          </div>
        </div>
      </header>

      <main className="ps-main">{children}</main>

      <EditorialFooter
        onNavigate={go}
        onOpenWorkbench={onOpenWorkbench}
        brand={
          <div className="ef-brand">
            <SiftlineLogo size={34} fontSize={32} />
            <p>
              {t(
                'Cross-border consumer insights, traceable VOC evidence, and unit-economics simulation for e-commerce teams.',
                '面向跨境电商的海外消费者原声研究、竞品口碑复核与单品经营模拟平台。',
              )}
            </p>
          </div>
        }
      />
    </div>
  );
}
