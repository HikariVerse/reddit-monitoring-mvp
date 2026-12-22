import type { MouseEvent, ReactNode } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { useI18n } from '../i18n/translations';
import '../styles/editorial-footer.css';

interface EditorialFooterProps {
  brand: ReactNode;
  onNavigate: (path: string) => void;
  onOpenWorkbench: (targetPath?: string) => void;
}

const workbenchPath = '/reports';

export function EditorialFooter({ brand, onNavigate, onOpenWorkbench }: EditorialFooterProps) {
  const { lang, setLang, t } = useI18n();
  const groups = [
    {
      title: t('Explore', '电商实战入口'),
      links: [
        { path: '/', label: t('Product Overview', '产品介绍') },
        { path: '/simulator', label: t('Profit & Return Simulator', '选品利润与退货沙盘') },
        { path: '/focus', label: t('Market Pulse', '行业聚焦') },
        { path: '/ai', label: t('AI Release Calendar', 'AI 发布日历') },
      ],
    },
    {
      title: t('Product & Resources', '工作台与商业方案'),
      links: [
        { path: workbenchPath, label: t('Reports & Workbench', '选品报告工作台') },
        { path: '/pricing', label: t('Plans & ROI Calculator', '商业化方案与 ROI') },
        { path: '/docs', label: t('Field Guide', '实战指南与文档') },
        { path: '/guide', label: t('Product Guide', '产品使用说明') },
      ],
    },
    {
      title: t('Transparency & Support', '透明与支持'),
      links: [
        {
          path: '/docs',
          label: t('Data Sources & Coverage', '数据来源与口径'),
          title: t('See “Reading the feed” in the product guide', '参阅置顶产品使用说明中的「阅读信息流」'),
        },
        { path: '/guide', label: t('User Instructions', '使用说明') },
      ],
    },
  ];

  function follow(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (path === workbenchPath) {
      onOpenWorkbench(path);
    } else {
      onNavigate(path);
    }
  }

  return (
    <footer className="ef-footer" lang={lang === 'zh' ? 'zh-Hans' : 'en'}>
      <section className="ef-cta" aria-labelledby="ef-cta-title">
        <div className="ef-inner">
          <p className="ef-eyebrow" lang="en">SIFTLINE · CROSS-BORDER E-COMMERCE PRACTICE</p>
          <h2 id="ef-cta-title">{t('Turn real buyer voices into profitable decisions.', '把海外真实买家原声，转化为可落地的电商经营决策。')}</h2>
          <p className="ef-lede">
            {t(
              'Validate product demand, trace return drivers, optimize listings, and simulate unit economics before scaling.',
              '从选品需求验证、差评与退货归因、Listing 卖点优化到单品毛利与降退货模拟，全链路可追溯核查。',
            )}
          </p>
          <div className="ef-actions">
            <a className="ef-action ef-action-primary" href={workbenchPath} onClick={(event) => follow(event, workbenchPath)}>
              {t('Open Workbench', '打开选品工作台')} <ArrowRight aria-hidden="true" size={20} />
            </a>
            <a className="ef-action" href="/simulator" onClick={(event) => follow(event, '/simulator')}>
              {t('Launch Profit Simulator', '打开经营利润沙盘')} <ArrowRight aria-hidden="true" size={20} />
            </a>
          </div>
        </div>
      </section>

      <div className="ef-links-surface">
        <div className="ef-inner">
          <nav className="ef-links-grid" aria-label={t('Footer navigation', '页脚导航')}>
            {brand}
            {groups.map(({ title, links }) => (
              <div className="ef-link-group" key={title}>
                <h3>{title}</h3>
                <ul>
                  {links.map(({ label, path, title: hint }) => (
                    <li key={path}>
                      <a href={path} title={hint} onClick={(event) => follow(event, path)}>{label}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>

          <div className="ef-legal">
            <small>© {new Date().getFullYear()} SIFTLINE</small>
            <div className="ef-language">
              <select
                aria-label={t('Language', '语言')}
                value={lang}
                onChange={(event) => setLang(event.target.value === 'en' ? 'en' : 'zh')}
              >
                <option value="zh" lang="zh-Hans">简体中文</option>
                <option value="en" lang="en">English</option>
              </select>
              <ChevronDown aria-hidden="true" size={16} />
            </div>
          </div>
        </div>
      </div>

      <div className="ef-wordmark-band" lang="en">
        <p className="ef-wordmark" aria-hidden="true">SIFTLINE</p>
        <p className="ef-tagline">DISCOVER WHAT MATTERS.</p>
      </div>
    </footer>
  );
}
