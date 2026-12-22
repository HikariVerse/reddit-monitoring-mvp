import React, { useEffect, useRef, useState } from 'react';
import {
  Newspaper,
  Cpu,
  FileChartColumn,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  Menu,
  Palette,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { SiftlineLogo } from '../components/BrandMark';
import { useLogo } from '../components/brandContext';
import { ExploreLiveDemoWidget, ReportExportLiveDemo } from '../components/public-home/ProductMotionDemos';
import { useTheme } from '../components/themeContext';
import { validateSearchTerm } from '../contracts/api';
import { useI18n } from '../i18n/translations';

interface HomepageProps {
  isAuthenticated: boolean;
  onOpenAuth: (tab?: 'login' | 'register') => void;
  onEnterWorkbench: (targetPath?: string) => void;
  onGoFeed?: (group?: string) => void;
  embedded?: boolean;
}

const PLATFORM_OPTIONS = [
  { value: '', label: 'All platforms', labelZh: '全部平台' },
  { value: 'reddit', label: 'Reddit', labelZh: 'Reddit' },
  { value: 'x', label: 'X', labelZh: 'X' },
  { value: 'web', label: 'News', labelZh: '资讯' },
] as const;

const SOLUTIONS_DATA = [
  {
    key: 'reports',
    tag: 'Reports',
    titleZh: '生成带原文的研究报告',
    titleEn: 'Reports with source material',
    descZh: '选定品类与研究问题，预检资料后再决定是否生成。报告会保留范围、样本和可用证据。',
    descEn: 'Check coverage before creating a report. Keep the research scope, sample counts and available evidence together.',
    route: '/reports/new',
    chartType: 'bars',
  },
  {
    key: 'explore',
    tag: 'Explore',
    titleZh: '比较产品反馈与价格提及',
    titleEn: 'Compare feedback and price mentions',
    descZh: '按平台查看样本，核对重复出现的问题和具体金额。原帖提到的价格不一定是成交价。',
    descEn: 'Review recurring issues and amounts by platform. Read the posts to distinguish budgets and list prices from purchases.',
    route: '/explore',
    chartType: 'lines',
  },
  {
    key: 'focus',
    tag: 'News',
    titleZh: '跟踪行业消息的出处',
    titleEn: 'Trace industry news',
    descZh: '按频道看近期资讯，在关联报道中比较不同来源对同一事件的描述。',
    descEn: 'Pick a news channel and compare how different sources cover the same event.',
    route: '/focus',
    chartType: 'bubbles',
  },
  {
    key: 'schedule',
    tag: 'Schedules',
    titleZh: '定期复查同一研究主题',
    titleEn: 'Revisit a question over time',
    descZh: '用同一套条件定期生成报告。启用计划前查看可用来源、执行时间和费用设置。',
    descEn: 'Reuse a scope for recurring reports. Check available sources, timing and costs before enabling a schedule.',
    route: '/reports',
    chartType: 'gauge',
  },
  {
    key: 'projects',
    tag: 'Projects',
    titleZh: '把同一品类的资料放在一起',
    titleEn: 'Keep category research together',
    descZh: '在项目里管理已有批次和归档关联，交接时可以重新查看分析范围与原文。',
    descEn: 'Manage batches and archive links in one project. Revisit the scope and evidence during a handoff.',
    route: '/projects?view=list',
    chartType: 'lines',
  },
  {
    key: 'collection',
    tag: 'Sources',
    titleZh: '检查数据缺口再补采',
    titleEn: 'Check gaps before collecting',
    descZh: '复用已授权的历史资料。需要补充新讨论时，先查看渠道配置、限额和采集范围。',
    descEn: 'Reuse authorized material first. Review providers, limits and scope before adding new discussions.',
    route: '/projects?view=list',
    chartType: 'gauge',
  },
  {
    key: 'original',
    tag: 'Posts',
    titleZh: '回到评论里核对购买场景',
    titleEn: 'Read the discussion behind a claim',
    descZh: '查看原帖、已收录的评论和观测记录，区别购买前的咨询和使用后的反馈。',
    descEn: 'Review stored replies and observations to separate pre-purchase questions from product experience.',
    route: '/content',
    chartType: 'bubbles',
  },
  {
    key: 'evidence',
    tag: 'Evidence',
    titleZh: '把分歧和反例带进评审',
    titleEn: 'Bring counterexamples to review',
    descZh: '查找支持和质疑结论的例子，检查样本覆盖，再导出可离线查看的报告。',
    descEn: 'Check sample coverage and supporting or conflicting examples before exporting a report for offline review.',
    route: '/reports',
    chartType: 'bars',
  },
  {
    key: 'workspace',
    tag: 'Workspace',
    titleZh: '保存查询、收藏和批注',
    titleEn: 'Keep queries, bookmarks and notes',
    descZh: '把常用条件和待复核的原文保存在个人工作区。资料可见范围由账户权限决定。',
    descEn: 'Save frequent queries and examples in your workspace. Access depends on your account permissions.',
    route: '/workspace',
    chartType: 'gauge',
  },
];

const STATS_DATA = [
  {
    num: '01',
    labelZh: '先确认哪些资料能用',
    labelEn: 'Check coverage',
    descZh: '核对时间、来源和样本量。单一平台的集中反馈只能说明这批样本中的情况。',
    descEn: 'Check dates, sources and counts. A cluster of feedback from one platform describes that sample.',
    route: '/explore',
  },
  {
    num: '02',
    labelZh: '逐条核对购买和退货线索',
    labelEn: 'Review the context',
    descZh: '查看原文与评论，把使用反馈、购买意向、询价和已退货的经历分开。',
    descEn: 'Read the surrounding discussion to separate purchase intent, price questions, product use and returns.',
    route: '/content',
  },
  {
    num: '03',
    labelZh: '把发现交给团队复核',
    labelEn: 'Share findings',
    descZh: '在报告中说明覆盖缺口和需要验证的判断。导出文件会包含报告内的原文摘录，请按授权范围分享。',
    descEn: 'Record gaps and next steps. The downloaded file can contain evidence excerpts, so share only with intended readers.',
    route: '/reports',
  },
];

interface ChannelShowcaseItem {
  id: string;
  category: 'news' | 'social';
  titleZh: string;
  titleEn: string;
  badgeZh: string;
  badgeEn: string;
  descZh: string;
  descEn: string;
  tagsZh: string[];
  tagsEn: string[];
  footZh: string;
  footEn: string;
  accent: string;
  tint: string;
  wide?: boolean;
  action: 'focus' | 'explore';
}

const CHANNEL_PREVIEW_GROUPS: ChannelShowcaseItem[] = [
  {
    id: 'social-trends',
    category: 'social',
    titleZh: '海外真实买家社区与口碑',
    titleEn: 'Overseas Buyer Communities & VOC',
    badgeZh: '核心选品阵地',
    badgeEn: 'Core VOC Source',
    descZh: '直连 Reddit 历史归档与 X 社媒讨论，挖掘消费者购买前纠结、使用后吐槽、退货触发点与真实价格预期。',
    descEn: 'Compare Reddit discussions and saved social posts to uncover pre-purchase hesitation, pain points, return drivers and price anchors.',
    tagsZh: ['Reddit 买家社区', 'X 口碑动态', '退货归因', '价格带洞察'],
    tagsEn: ['Reddit Archive', 'X Sentiment', 'Return Drivers', 'Price Anchors'],
    footZh: '一键进入智能探索、Listing 卖点提炼与利润沙盘',
    footEn: 'One-click Explore, Listing briefs & Simulator',
    accent: '#287f75',
    tint: '#e6f3ef',
    wide: true,
    action: 'explore',
  },
  {
    id: 'tech-media',
    category: 'news',
    titleZh: '消费电子与新品评测媒体',
    titleEn: 'Consumer Tech & Hardware Reviews',
    badgeZh: '多源去重聚合',
    badgeEn: 'Deduplicated',
    descZh: '跟踪权威消费电子与硬件评测媒体，掌握海外爆款新品上市节奏、竞品参数升级与卖点风向。',
    descEn: 'T1/T2 consumer hardware reviews and product launches clustered by story to track competitor differentiation.',
    tagsZh: ['新品上市', '硬件横评', '卖点风向'],
    tagsEn: ['Product Launches', 'Hardware Reviews', 'Differentiation'],
    footZh: '支持每日 08:00 跨境品类简报',
    footEn: 'Daily 08:00 digest ready',
    accent: '#3c70a8',
    tint: '#eaf1fa',
    action: 'focus',
  },
  {
    id: 'ai-firsthand',
    category: 'news',
    titleZh: 'AI 工具与出海效率动态',
    titleEn: 'AI Tools & E-Commerce Productivity',
    badgeZh: 'T1 官方信源',
    badgeEn: 'T1 Official',
    descZh: '跟踪主流 AI 厂商官方发布与多模态能力更新，评估在选品分析、详情页文案与客服自动化中的应用。',
    descEn: 'Official AI lab updates and capability releases relevant to product research, listing workflows and automation.',
    tagsZh: ['官方发布', 'AI 选品工具', '自动化能力'],
    tagsEn: ['Official Releases', 'AI Workflows', 'Automation'],
    footZh: '联动 AI 发布日历与专题追踪',
    footEn: 'Linked to AI Release Calendar',
    accent: '#635599',
    tint: '#f0edf8',
    action: 'focus',
  },
  {
    id: 'dev-infra',
    category: 'news',
    titleZh: '独立站与技术生态讨论',
    titleEn: 'DTC Tech & Builder Communities',
    badgeZh: '高密度实战',
    badgeEn: 'Practitioner',
    descZh: '聚合一线工程与独立站开发者讨论，捕捉海外支付、站群架构、转化工具与 SaaS 选型的真实反馈。',
    descEn: 'Practitioner discussions on commerce tooling, web performance, payment reliability and SaaS selection.',
    tagsZh: ['独立站工具', '转化性能', '实战反馈'],
    tagsEn: ['DTC Tooling', 'Conversion Perf', 'Real Feedback'],
    footZh: '多源印证 · 原文直达',
    footEn: 'Cross-source verified',
    accent: '#a5773e',
    tint: '#f8f0e4',
    action: 'focus',
  },
  {
    id: 'science-frontier',
    category: 'news',
    titleZh: '材料工艺与消费趋势前沿',
    titleEn: 'Materials & Frontier Product Trends',
    badgeZh: '可信前沿来源',
    badgeEn: 'Verified Frontier',
    descZh: '关注电池储能、声学传感、新材料与人体工学等底层技术突破，在品类爆发前预判下一代高溢价卖点。',
    descEn: 'Track breakthroughs in battery chemistry, acoustics, sensors and ergonomics before they reach mass-market shelves.',
    tagsZh: ['电池储能', '新材料工艺', '未来爆品'],
    tagsEn: ['Battery Tech', 'Materials', 'Next-Gen SKUs'],
    footZh: '来源分级清晰 · 可溯源原文',
    footEn: 'Tiered & traceable sources',
    accent: '#0f766e',
    tint: '#e7f5f3',
    wide: true,
    action: 'focus',
  },
];

function ChannelCardIllustration({ id, accent }: { id: string; accent: string }) {
  if (id === 'ai-firsthand') {
    return (
      <svg viewBox="0 0 48 48" className="hp-ch-svg" aria-hidden="true">
        <circle cx="24" cy="24" r="14" fill="none" stroke={accent} strokeWidth="1.5" strokeDasharray="3 2.5" />
        <path d="M24 12 L27 21 L36 24 L27 27 L24 36 L21 27 L12 24 L21 21 Z" fill={accent} opacity="0.88" />
        <circle cx="36" cy="13" r="3" fill={accent} opacity="0.45" />
      </svg>
    );
  }
  if (id === 'dev-infra') {
    return (
      <svg viewBox="0 0 48 48" className="hp-ch-svg" aria-hidden="true">
        <rect x="7" y="10" width="34" height="28" rx="5" fill="#ffffff" stroke={accent} strokeWidth="1.7" />
        <path d="M7 17 H41" stroke={accent} strokeWidth="1.4" opacity="0.4" />
        <circle cx="12" cy="13.5" r="1.4" fill={accent} />
        <circle cx="16.5" cy="13.5" r="1.4" fill={accent} opacity="0.55" />
        <path d="M14 24 L19 28 L14 32" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M23 31 H34" stroke={accent} strokeWidth="2" strokeLinecap="round" opacity="0.7" />
      </svg>
    );
  }
  if (id === 'tech-media') {
    return (
      <svg viewBox="0 0 48 48" className="hp-ch-svg" aria-hidden="true">
        <rect x="8" y="9" width="32" height="30" rx="5" fill="#ffffff" stroke={accent} strokeWidth="1.7" />
        <rect x="13" y="14" width="12" height="10" rx="2" fill={accent} opacity="0.25" />
        <path d="M28 16 H35 M28 21 H34 M13 29 H35 M13 33.5 H27" stroke={accent} strokeWidth="2" strokeLinecap="round" opacity="0.85" />
      </svg>
    );
  }
  if (id === 'science-frontier') {
    return (
      <svg viewBox="0 0 48 48" className="hp-ch-svg" aria-hidden="true">
        <ellipse cx="24" cy="24" rx="16" ry="7" transform="rotate(-30 24 24)" fill="none" stroke={accent} strokeWidth="1.6" />
        <ellipse cx="24" cy="24" rx="16" ry="7" transform="rotate(30 24 24)" fill="none" stroke={accent} strokeWidth="1.6" opacity="0.7" />
        <circle cx="24" cy="24" r="4" fill={accent} />
        <circle cx="37" cy="17" r="2.4" fill={accent} opacity="0.65" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" className="hp-ch-svg" aria-hidden="true">
      <rect x="7" y="10" width="34" height="28" rx="5" fill="#ffffff" stroke={accent} strokeWidth="1.6" />
      <path d="M12 31 L19 25 L25 27 L32 17 L37 21" fill="none" stroke={accent} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="17" r="3" fill={accent} />
      <circle cx="19" cy="25" r="2.2" fill={accent} opacity="0.65" />
    </svg>
  );
}

const RESOURCES_DATA = [
  {
    titleZh: '开放式耳机佩戴体验',
    titleEn: 'Open-ear headphones',
    descZh: '比较跑步和通勤场景中的舒适度、漏音和佩戴稳定性。',
    descEn: 'Compare fit, comfort and sound leakage on runs and commutes.',
    tags: ['Earphones','Reddit'],
    tone: 'opal',
    route: '/explore?platform=reddit&query=open%20ear%20headphones',
  },
  {
    titleZh: '便携储能电源的购买顾虑',
    titleEn: 'Portable power stations',
    descZh: '关注续航、扩容、兼容性和总预算，逐条核对买家提供的金额。',
    descEn: 'Look for runtime, expansion, compatibility and what buyers include in the budget.',
    tags: ['Power stations','Commerce'],
    tone: 'dark',
    route: '/reports/new?template=commerce&topic=portable%20power%20station',
  },
  {
    titleZh: '跑鞋退换货线索',
    titleEn: 'Running shoe returns',
    descZh: '查看尺码、支撑性与耐用性相关讨论，区分已退货和考虑退货。',
    descEn: 'Check size, support and wear. Separate completed returns from potential ones.',
    tags: ['Running shoes','Reddit'],
    tone: 'wisteria',
    route: '/explore?platform=reddit&query=running%20shoes',
  },
  {
    titleZh: '扫地机器人使用反馈',
    titleEn: 'Robot vacuum feedback',
    descZh: '找出清扫盲区、避障和后期维护中反复被提及的问题。',
    descEn: 'Investigate missed spots, obstacle avoidance and maintenance.',
    tags: ['Robot vacuums','Commerce'],
    tone: 'opal',
    route: '/reports/new?template=commerce&topic=robot%20vacuum',
  },
];

function activateCard(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key === 'Enter') event.currentTarget.click();
}

function MiniCardVisual({ type }: { type: string }) {
  if (type === 'gauge') {
    return (
      <div className="hp-sol-mock-inner">
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>
          <span>QUOTA &amp; DENSITY</span>
          <span style={{ color: 'var(--teal)' }}>DEMO</span>
        </div>
        <svg viewBox="0 0 180 95" style={{ width: '100%', height: 'auto', margin: '6px 0' }}>
          <path d="M 24 80 A 66 66 0 0 1 156 80" fill="none" stroke="#e9ece6" strokeWidth="14" strokeLinecap="round" />
          <path d="M 24 80 A 66 66 0 0 1 138 35" fill="none" stroke="var(--purple)" strokeWidth="14" strokeLinecap="round" />
          <text x="90" y="72" textAnchor="middle" fontSize="22" fontWeight="700" fill="var(--ink)">
            84%
          </text>
          <text x="90" y="88" textAnchor="middle" fontSize="9" fill="#59645c">
            Safe headroom
          </text>
        </svg>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)' }}>
          <span>Daily req: 28/120</span>
          <span>Rev 3</span>
        </div>
      </div>
    );
  }
  if (type === 'bubbles') {
    return (
      <div className="hp-sol-mock-inner">
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>SIGNAL CLUSTERS</div>
        <svg viewBox="0 0 210 118" style={{ width: '100%', height: 'auto' }}>
          <line x1="20" y1="18" x2="195" y2="18" stroke="#eef1ef" />
          <line x1="20" y1="56" x2="195" y2="56" stroke="#eef1ef" />
          <line x1="20" y1="94" x2="195" y2="94" stroke="#eef1ef" />
          <circle cx="62" cy="52" r="24" fill="var(--purple)" opacity="0.88" />
          <circle cx="112" cy="70" r="28" fill="var(--teal)" opacity="0.85" />
          <circle cx="158" cy="40" r="18" fill="var(--wisteria)" opacity="0.92" />
          <circle cx="164" cy="84" r="12" fill="var(--apricot)" opacity="0.9" />
        </svg>
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>Pain vs. Discussion Density</div>
      </div>
    );
  }
  if (type === 'bars') {
    return (
      <div className="hp-sol-mock-inner">
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>按日声量分桶</div>
        <svg viewBox="0 0 210 112" style={{ width: '100%', height: 'auto' }}>
          {[42, 68, 0, 84, 56, 92, 64].map((h, i) =>
            h === 0 ? (
              <line key={i} x1={18 + i * 26} y1="98" x2={34 + i * 26} y2="98" stroke="#cfd5d1" strokeDasharray="2 2" strokeWidth="2" />
            ) : (
              <rect
                key={i}
                x={18 + i * 26}
                y={98 - h}
                width="16"
                height={h}
                rx="3"
                fill={i % 2 === 0 ? 'var(--purple)' : 'var(--teal)'}
              />
            ),
          )}
        </svg>
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>Gap days preserved (no zero-fill)</div>
      </div>
    );
  }
  return (
    <div className="hp-sol-mock-inner">
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>
        <span>跨平台观测快照</span>
        <span style={{ color: 'var(--purple)' }}>Reddit · X · Bluesky</span>
      </div>
      <svg viewBox="0 0 210 110" style={{ width: '100%', height: 'auto' }}>
        <line x1="12" y1="24" x2="198" y2="24" stroke="#eef1ef" />
        <line x1="12" y1="58" x2="198" y2="58" stroke="#eef1ef" />
        <line x1="12" y1="92" x2="198" y2="92" stroke="#eef1ef" />
        <path d="M 14 78 L 52 72 L 94 58 L 138 38 L 194 26" fill="none" stroke="var(--purple)" strokeWidth="2.4" />
        <path d="M 14 86 L 52 80 L 94 74 L 138 66 L 194 52" fill="none" stroke="var(--teal)" strokeWidth="2.2" />
        <path d="M 14 68 L 52 62 L 94 46 L 138 48 L 194 38" fill="none" stroke="var(--apricot)" strokeWidth="2" />
      </svg>
      <div style={{ fontSize: 11, color: 'var(--muted)' }}>UTC Daily Time Basis</div>
    </div>
  );
}

export function Homepage({ isAuthenticated, onOpenAuth, onEnterWorkbench, onGoFeed, embedded = false }: HomepageProps) {
  const { lang, setLang, t } = useI18n();
  const { activeLogo, setSwitcherOpen } = useLogo();
  const { palette, setStudioOpen } = useTheme();

  const [scrolled, setScrolled] = useState(false);
  const [openMega, setOpenMega] = useState<'product' | 'solutions' | 'resources' | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Hero query pill
  const [heroQuery, setHeroQuery] = useState('');
  const [heroMode, setHeroMode] = useState<'explore' | 'report'>('explore');
  const [heroPlatform, setHeroPlatform] = useState('');
  const heroInput = useRef<HTMLInputElement>(null);
  const [heroError, setHeroError] = useState<string | null>(null);

  // Solutions accordion + carousel
  const [expandedSol, setExpandedSol] = useState<string | null>(null);
  const solTrackRef = useRef<HTMLDivElement>(null);
  const resTrackRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Stats active row
  const [activeStat, setActiveStat] = useState(0);
  const [channelFilter, setChannelFilter] = useState<'all' | 'news' | 'social'>('all');

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-hp-reveal]'));
    if (typeof IntersectionObserver === 'undefined') {
      nodes.forEach((n) => n.classList.add('is-visible'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' },
    );
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);

  const handleHeroSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setHeroError(null);
    const trimmed = heroQuery.trim();
    if (trimmed) {
      const err = validateSearchTerm(trimmed);
      if (err) {
        setHeroError(t(err, trimmed.normalize('NFKC').length > 200 ? '研究主题请控制在 200 个字符以内。' : '研究主题含有不可见的控制字符，请修改。'));
        heroInput.current?.focus();
        return;
      }
    }
    if (heroMode === 'report') {
      const qs = new URLSearchParams();
      if (trimmed) qs.set('topic', trimmed);
      onEnterWorkbench(`/reports/new${qs.toString() ? `?${qs.toString()}` : ''}`);
      return;
    }
    const qs = new URLSearchParams();
    if (trimmed) qs.set('query', trimmed);
    if (heroPlatform) qs.set('platform', heroPlatform);
    onEnterWorkbench(`/explore${qs.toString() ? `?${qs.toString()}` : ''}`);
  };

  const scrollTrack = (ref: React.RefObject<HTMLDivElement | null>, dir: -1 | 1) => {
    ref.current?.scrollBy({ left: dir * 430, behavior: 'smooth' });
  };

  return (
    <div ref={rootRef} className="hp-root">
      {!embedded && (
        <>
          {/* Top Announcement Ribbon */}
          <div className="hp-promo-strip">
            <strong>{t('EXPLORE SIFTLINE', '探索 SIFTLINE')}</strong>
            <span>
              {t(
                'The unified social, community & thread-aware market intelligence workbench',
                '面向社区讨论树、多渠道观测与痛点信号的统一市场情报工作台',
              )}
            </span>
          </div>

          {/* Sticky Semrush-Style Header */}
          <header className={`hp-header-wrap ${scrolled ? 'scrolled' : ''} ${openMega ? 'menu-open' : ''}`}>
        <div className="hp-header">
          <div className="hp-brand-cluster">
            <button
              type="button"
              className="hp-logo-btn"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              <SiftlineLogo
                size={28}
                fontSize={20}
                subLabel={t('Market Intelligence', '市场信号情报')}
              />
            </button>
            <button
              type="button"
              className="hp-mark-pill"
              onClick={() => setSwitcherOpen(true)}
              title={t('Switch among 30 brand SVG marks', '切换 30 套品牌图标方案')}
            >
              <span>
                {activeLogo.num}/30
              </span>
              <ChevronDown size={12} />
            </button>
            <button
              type="button"
              className="hp-mark-pill"
              onClick={() => setStudioOpen(true)}
              title={t('Switch brand color palette presets or customize colors', '切换品牌配色预设或自定义颜色替换')}
            >
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 99,
                  background: palette.accent,
                  border: '1px solid rgba(0,0,0,0.2)',
                  display: 'inline-block',
                }}
              />
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 99,
                  background: palette.accent2,
                  marginLeft: -5,
                  border: '1px solid rgba(0,0,0,0.15)',
                  display: 'inline-block',
                }}
              />
              <Palette size={11} />
              <span>{lang === 'zh' ? palette.nameZh.split(' ')[0] : palette.nameEn.split(' ')[0]}</span>
              <ChevronDown size={12} />
            </button>
          </div>

          <nav className="hp-nav" aria-label="Main navigation">
            <button
              type="button"
              className={`hp-nav-item ${openMega === 'product' ? 'active' : ''}`}
              onClick={() => setOpenMega(openMega === 'product' ? null : 'product')}
            >
              {t('Product', '产品矩阵')} <ChevronDown size={14} />
            </button>
            <a className="hp-nav-item" href="#capabilities" onClick={() => setOpenMega(null)}>
              {t('Capabilities', '能力体系')}
            </a>
            <button
              type="button"
              className={`hp-nav-item ${openMega === 'solutions' ? 'active' : ''}`}
              onClick={() => setOpenMega(openMega === 'solutions' ? null : 'solutions')}
            >
              {t('Solutions', '场景方案')} <ChevronDown size={14} />
            </button>
            <button
              type="button"
              className={`hp-nav-item ${openMega === 'resources' ? 'active' : ''}`}
              onClick={() => setOpenMega(openMega === 'resources' ? null : 'resources')}
            >
              {t('Resources', '研究资源')} <ChevronDown size={14} />
            </button>
            {onGoFeed && (
              <button
                type="button"
                className="hp-nav-item"
                onClick={() => {
                  setOpenMega(null);
                  onGoFeed();
                }}
              >
                {t('Read Stories', '阅读信息流')}
              </button>
            )}
            <button
              type="button"
              className="hp-nav-item"
              onClick={() => {
                setOpenMega(null);
                onEnterWorkbench('/projects');
              }}
            >
              {t('Workbench', '进入工作台')} <ArrowUpRight size={14} />
            </button>
          </nav>

          <div className="hp-actions">
            <button
              type="button"
              className="hp-lang-chip"
              onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
              title="Toggle EN / 中文"
            >
              {lang === 'en' ? '中文' : 'EN'}
            </button>
            {onGoFeed && (
              <button
                type="button"
                className="sr-btn sr-btn--outline sr-btn--sm"
                onClick={() => onGoFeed?.()}
              >
                {t('Read Stories', '阅读信息流')}
              </button>
            )}
            <button
              type="button"
              className="sr-btn sr-btn--outline sr-btn--sm"
              onClick={() => onOpenAuth('login')}
            >
              {isAuthenticated ? t('Switch Account', '切换账号') : t('Log In', '登录')}
            </button>
            <button
              type="button"
              className="sr-btn sr-btn--dark sr-btn--sm"
              onClick={() => onEnterWorkbench('/projects')}
            >
              {isAuthenticated ? t('Open Workbench', '打开工作台') : t('Start for free', '立即体验')}
            </button>
          </div>

          <button
            type="button"
            className="hp-mobile-toggle"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>

        {/* Mega Menus (Semrush 4-column + featured card) */}
        {openMega && (
          <div className="hp-megamenu" onMouseLeave={() => setOpenMega(null)}>
            <div className="hp-megamenu-inner">
              {openMega === 'product' && (
                <>
                  <div className="hp-mega-col">
                    <h4>{t('Monitoring & Overview', '项目监测与总览')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/projects'); }}>
                        {t('Projects Overview', '监测项目概览')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/projects'); }}>
                        {t('Daily Facets & Trends', 'UTC 分日趋势分析')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/projects'); }}>
                        {t('Cross-Provider Attribution', '跨渠道发现归因')}
                      </button>
                    </div>
                  </div>
                  <div className="hp-mega-col">
                    <h4>{t('Research & Discovery', '内容检索与深挖')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content'); }}>
                        {t('Content Explorer', '内容流检索台')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content?signal=pain'); }}>
                        {t('Pain Signal Filter', '中英文痛点信号筛选')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content'); }}>
                        {t('3-View Thread Tree', '三视图讨论评论树')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content'); }}>
                        {t('Batch Reddit Hydration', 'Reddit 批量评论水合')}
                      </button>
                    </div>
                  </div>
                  <div className="hp-mega-col">
                    <h4>{t('Collection & Quotas', '来源与预算治理')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/sources'); }}>
                        {t('Sources & Capabilities', '采集来源与能力约束')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/sources'); }}>
                        {t('Push Ingest (1 MiB)', '外部标准化推流导入')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/sources'); }}>
                        {t('Provider Budgets', '渠道日/月预算额度')}
                      </button>
                    </div>
                  </div>
                  <div className="hp-mega-col">
                    <h4>{t('Workspace & Access', '工作区与权限')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/workspace'); }}>
                        {t('Saved Queries & Notes', '保存查询与个人批注')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/settings'); }}>
                        {t('Machine API Keys', '机器 API 密钥管理')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/settings'); }}>
                        {t('Invite Codes (RBAC)', '团队邀请码与角色矩阵')}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {openMega === 'solutions' && (
                <>
                  <div className="hp-mega-col">
                    <h4>{t('By Use Case', '按研究场景')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content?signal=pain'); }}>
                        {t('Buyer Pain Discovery', '客户痛点与抱怨挖掘')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content?signal=discussion'); }}>
                        {t('High-Engagement Threads', '高热讨论帖跟踪')}
                      </button>
                    </div>
                  </div>
                  <div className="hp-mega-col">
                    <h4>{t('By Platform', '按目标平台')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content?platform=reddit'); }}>Reddit (kaix / red_crawler)</button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content?platform=x'); }}>X (twitterapis / scrapebadger)</button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content?platform=bluesky'); }}>Bluesky AppView</button>
                    </div>
                  </div>
                  <div className="hp-mega-col">
                    <h4>{t('By Team Role', '按团队角色')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/settings'); }}>Owner · Governance &amp; Admin Invites</button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/sources'); }}>Admin · Collection &amp; Quotas</button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/workspace'); }}>Viewer · Read &amp; Annotations</button>
                    </div>
                  </div>
                  <div className="hp-mega-col">
                    <h4>{t('Data Exports', '流式导出')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content'); }}>
                        {t('Verified JSON Stream', '校验完整性的 JSON 导出')}
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/content'); }}>
                        {t('Formula-Safe CSV', '防公式注入 CSV 导出')}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {openMega === 'resources' && (
                <>
                  <div className="hp-mega-col">
                    <h4>{t('Data Standards', '数据口径规范')}</h4>
                    <div className="hp-mega-links">
                      <a className="hp-mega-link" href="#index" onClick={() => setOpenMega(null)}>
                        {t('Stored-Sample Coverage', '已存样本口径声明')}
                      </a>
                      <a className="hp-mega-link" href="#stats" onClick={() => setOpenMega(null)}>
                        {t('Non-Zero-Fill Trends', '空缺日期不补零原则')}
                      </a>
                    </div>
                  </div>
                  <div className="hp-mega-col">
                    <h4>{t('API Contracts', '接口与系统探针')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/settings'); }}>
                        OpenAPI 3.0 Inspector
                      </button>
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onEnterWorkbench('/settings'); }}>
                        /healthz &amp; /readyz Probes
                      </button>
                    </div>
                  </div>
                  <div className="hp-mega-col">
                    <h4>{t('Brand System', '品牌设计')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); setSwitcherOpen(true); }}>
                        {t('Explore 30 Logo Concepts', '浏览 30 套 SVG 品牌图标')}
                      </button>
                    </div>
                  </div>
                  <div className="hp-mega-col">
                    <h4>{t('Quick Launch', '快速开始')}</h4>
                    <div className="hp-mega-links">
                      <button className="hp-mega-link" onClick={() => { setOpenMega(null); onOpenAuth('register'); }}>
                        {t('Redeem Invite Code', '使用邀请码注册')}
                      </button>
                    </div>
                  </div>
                </>
              )}

              <div className="hp-mega-feature">
                <div className="hp-mega-feature-mock">
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)', marginBottom: 6 }}>
                    <span>SIGNAL GATEWAY</span>
                    <span className="wb-pill wb-pill--purple">v1</span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
                    {t('Direct access to Siftline datasets via Machine Keys', '通过受限机器密钥直连 Siftline 数据网关')}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>43-char Bearer · SHA-256 hashed</div>
                </div>
                <button
                  type="button"
                  className="hp-mega-link"
                  style={{ fontWeight: 700, color: 'var(--ink)' }}
                  onClick={() => {
                    setOpenMega(null);
                    onEnterWorkbench('/settings');
                  }}
                >
                  {t('Configure API Keys →', '前往配置机器密钥 →')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mobile Menu Drawer */}
        {mobileMenuOpen && (
          <div style={{ background: 'var(--white)', borderTop: '1px solid var(--wb-border)', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <button className="hp-mega-link" onClick={() => { setMobileMenuOpen(false); onEnterWorkbench('/projects'); }}>{t('Projects Overview', '监测项目概览')}</button>
            <button className="hp-mega-link" onClick={() => { setMobileMenuOpen(false); onEnterWorkbench('/content'); }}>{t('Content Explorer', '内容检索与评论树')}</button>
            <button className="hp-mega-link" onClick={() => { setMobileMenuOpen(false); onEnterWorkbench('/sources'); }}>{t('Sources & Budgets', '来源采集与预算')}</button>
            <button className="hp-mega-link" onClick={() => { setMobileMenuOpen(false); setSwitcherOpen(true); }}>{t('Switch Brand Logo (30)', '更换品牌图标 (30选1)')}</button>
            <button className="hp-mega-link" onClick={() => { setMobileMenuOpen(false); setStudioOpen(true); }}>{t('Color Palette Studio', '更换首页配色方案')}</button>
            <div style={{ display: 'flex', gap: 10, paddingTop: 10, borderTop: '1px solid var(--wb-border-soft)' }}>
              <button className="sr-btn sr-btn--outline sr-btn--sm" style={{ flex: 1 }} onClick={() => { setMobileMenuOpen(false); onOpenAuth('login'); }}>
                {t('Log In', '登录')}
              </button>
              <button className="sr-btn sr-btn--dark sr-btn--sm" style={{ flex: 1 }} onClick={() => { setMobileMenuOpen(false); onEnterWorkbench('/projects'); }}>
                {t('Workbench', '工作台')}
              </button>
            </div>
          </div>
        )}
      </header>
        </>
      )}

      {/* Hero Band (Mineral Opal -> Soft Wisteria gradient + Concentric Texture) */}
      <div className="hp-hero-band">
        <div className="hp-hero-bg" aria-hidden="true">
          <div className="hp-hero-rings" />
          <div className="hp-hero-rings hp-hero-rings--left" />
          <div className="hp-hero-slash" />
        </div>
        <section className="hp-hero">
          <div className="hp-hero-kicker">
            <span className="hp-live-dot" aria-hidden="true" />
            <span>{t('Cross-border commerce research & simulation', '跨境电商 · 消费者洞察与经营模拟')}</span>
          </div>
          <h1>{t('What matters to your buyers?', '买家为什么选它，又为什么退货？')}</h1>
          <p className="hp-hero-sub">
            {t(
              'Look for recurring issues, purchase decisions and price mentions in Reddit, X and industry news. Check the original discussions and export your findings for offline review.',
              '从 Reddit、X 和行业资讯中查找产品痛点、购买顾虑和价格线索。核对讨论原文，再导出可离线阅读的研究报告。',
            )}
          </p>
          <div className="hp-hero-mode-bar" role="group" aria-label={t('Research task', '研究方式')}>
            <button type="button" aria-pressed={heroMode === 'explore'} className={`hp-hero-mode-btn ${heroMode === 'explore' ? 'active' : ''}`}
              onClick={() => setHeroMode('explore')}>{t('Check samples', '先看样本')}</button>
            <button type="button" aria-pressed={heroMode === 'report'} className={`hp-hero-mode-btn ${heroMode === 'report' ? 'active' : ''}`}
              onClick={() => setHeroMode('report')}>{t('Create a report', '制作报告')}</button>
          </div>

          <form className="hp-search-tray" onSubmit={handleHeroSubmit}>
            <div className="hp-search-input-wrap">
              <Search size={17} color="#7a847e" />
              <input
                ref={heroInput}
                aria-invalid={Boolean(heroError)}
                aria-describedby={heroError ? 'home-topic-error' : 'home-topic-hint'}
                value={heroQuery}
                onChange={(e) => {
                  setHeroQuery(e.target.value);
                  setHeroError(null);
                }}
                placeholder={heroMode === 'report' ? t('What do you want to learn?', '例如，耳机退货的主要原因') : t('Product or brand', '输入品类、品牌或问题')}
                aria-label={t('Research topic', '研究主题')}
              />
            </div>
            {heroMode === 'explore' && (
              <select className="hp-scope-btn" aria-label={t('Research platform', '研究平台')} value={heroPlatform}
                onChange={event => setHeroPlatform(event.target.value)}>
                {PLATFORM_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>
                  {lang === 'zh' ? opt.labelZh : opt.label}
                </option>)}
              </select>
            )}
            <button type="submit" className="sr-btn sr-btn--wisteria sr-btn--lg">
              {heroMode === 'report' ? t('Set up report', '设置报告') : t('Explore samples', '查看可用样本')}
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </form>
          {heroError && <p id="home-topic-error" role="alert">{heroError}</p>}
          <p id="home-topic-hint" className="hp-start-note">
            {isAuthenticated
              ? t('Review the scope before starting. Available sources depend on your access.', '可用资料取决于账号权限。下一步可核对研究范围。')
              : t('Sign in to continue with this topic. Opening the workbench does not start a paid job.', '登录后保留研究主题。进入工作台不会启动付费任务。')}
          </p>

          <div className="hp-hero-hint">
            <span>{t('Try a topic', '试试这些主题')}</span>
            {(lang === 'zh'
              ? ['开放式耳机退货痛点', '便携储能电源价格带', '扫地机器人差评归因', '人体工学椅海外口碑']
              : ['open ear headphones', 'portable power station', 'robot vacuum returns', 'ergonomic office chair']
            ).map((sample) => (
              <button
                key={sample}
                type="button"
                className="hp-hero-chip"
                onClick={() => {
                  setHeroQuery(sample);
                  setHeroError(null);
                  heroInput.current?.focus();
                }}
              >
                {sample}
              </button>
            ))}
          </div>
          <nav className="hp-public-paths" aria-label={t('Explore public resources', '浏览公开内容')}>
            <span>{isAuthenticated ? t('Quick access', '快捷入口') : t('No sign-in needed', '无需登录')}</span>
            <a href="/simulator"><Sparkles size={16} aria-hidden />{t('Profit & return simulator', '选品利润与退货沙盘')}</a>
            <a href="/pricing"><Cpu size={16} aria-hidden />{t('Plans & ROI', 'SaaS 商业方案与 ROI')}</a>
            <a href="/focus"><Newspaper size={16} aria-hidden />{t('Market pulse', '行业聚焦资讯')}</a>
            <button type="button" onClick={() => {
              const report = document.getElementById('home-example-report');
              report?.focus({preventScroll:true});
              report?.scrollIntoView({block:'start'});
            }}><FileChartColumn size={16} aria-hidden />{t('Sample report', '报告样例')}</button>
          </nav>
        </section>

        {/* Dual Asymmetric Promo Cards — Spotlight #1: One-Click Explore + Signal Focus */}
        <section className="hp-promo-grid hp-reveal" data-hp-reveal>
          <div className="hp-promo-card hp-promo-card--primary">
            <div className="hp-promo-hatch sem-hatch-wisteria" />
            <div className="hp-promo-copy">
              <div>
                <div className="hp-promo-pill">{t('01 · Sample review', '01 · 样本核对')}</div>
                <h2>{t('From issues to original posts', '从高频问题回到讨论原文')}</h2>
              </div>
              <div>
                <p className="hp-promo-desc">
                  {t(
                    'Compare product issues, purchases and price mentions across available discussions. Check the original words before reporting a finding.',
                    '对比产品痛点、购买意向和价格提及。点开原文，检查不同平台的买家说的是不是同一个问题。',
                  )}
                </p>
                <button
                  type="button"
                  className="sr-btn sr-btn--white"
                  onClick={() => onEnterWorkbench('/explore')}
                >
                  {t('Launch Intelligent Explore', '进入智能洞察探索')}
                </button>
              </div>
            </div>

            {/* Embedded Animated One-Click Explore Showcase */}
            <div className="hp-promo-frame">
              <ExploreLiveDemoWidget
                onExploreTopic={(q) => onEnterWorkbench(`/explore?query=${encodeURIComponent(q)}`)}
              />
            </div>
          </div>

          <div className="hp-promo-card hp-promo-card--secondary">
            <div className="hp-promo-hatch sem-hatch-wisteria" />
            <div style={{ position: 'relative', zIndex: 2 }}>
              <div className="hp-promo-pill hp-promo-pill--ink">{t('NEWS', '行业消息')}</div>
              <h2>{t('Signal Focus', '信息聚焦')}</h2>
            </div>

            {/* Subtle Animated Live Channel Feed Preview */}
            <div className="hp-focus-mini-list" aria-hidden="true">
              {[
                { tag: 'NEW', title: t('Consumer Hardware & Launch Watch', '消费电子新品上市与评测动向'), meta: t('Grouped by product story', '按事件合并多源报道') },
                { tag: 'HOT', title: t('Cross-Border Category Pulse', '海外爆品热词与品类升温'), meta: t('Rising terms tracked', '热词升温识别') },
                { tag: 'BRIEF', title: t('Daily Market Digests', '每日 08:00 跨境品类简报'), meta: t('Browse by date', '按日浏览复盘') },
              ].map((row, idx) => (
                <div key={row.tag} className="hp-focus-mini-row" style={{ animationDelay: `${idx * 160}ms` }}>
                  <span className="hp-focus-mini-tag">{row.tag}</span>
                  <div style={{ minWidth: 0 }}>
                    <strong>{row.title}</strong>
                    <span>{row.meta}</span>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ position: 'relative', zIndex: 2 }}>
              <p className="hp-promo-desc">
                {t(
                  'Browse recent stories and digests by channel, compare sources, and follow the links to the original reporting.',
                  '按频道查看近期资讯和日报，比较同一事件的不同来源，回到原始报道核实细节。',
                )}
              </p>
              <button
                type="button"
                className="sr-btn sr-btn--outline"
                onClick={() => onGoFeed?.()}
              >
                {t('Open Signal Focus', '进入信息聚焦')}
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Engine & Supply Logo Strip */}
      <section className="hp-logos-band hp-reveal" data-hp-reveal aria-label="Supported engines and data channels">
        {[
          { name: t('Linked Reddit archives', 'Reddit 历史归档'), dot: 'var(--purple)' },
          { name: t('Budgeted collection', '按预算补采'), dot: '#527bc5' },
          { name: t('Signal Focus · RSS / HN', '信息聚焦 · RSS / HN'), dot: '#d68245' },
          { name: t('Optional AI summaries', '可选 AI 归纳'), dot: 'var(--purple)' },
          { name: t('Layered Topic Research', '智能分层专题研究'), dot: 'var(--teal)' },
          { name: t('Offline Interactive HTML', '单文件交互 HTML 导出'), dot: 'var(--ink)' },
        ].map((item) => (
          <div key={item.name} className="hp-source-emblem">
            <span style={{ width: 9, height: 9, borderRadius: 2, background: item.dot, display: 'inline-block' }} />
            <span>{item.name}</span>
          </div>
        ))}
      </section>

      {/* Enterprise Dark Showcase — Spotlight #2: One-Click Report Generation & Offline Interactive HTML Export */}
      <section id="home-example-report" aria-label={t('Sample report', '报告样例')} tabIndex={-1} className="hp-enterprise-wrap hp-reveal" data-hp-reveal>
        <div className="hp-enterprise-card">
          <div className="hp-prism-backdrop" />
          <div className="hp-enterprise-copy">
            <div className="hp-ent-badge">{t('02 · Research reports', '02 · 研究报告')}</div>
            <h2>{t('Share a report your team can check', '带着样本和证据开评审会')}</h2>
            <p>
              {t(
                'Choose a report template, review the material and export your findings as an offline HTML file. AI summaries are optional when a model is connected.',
                '选择模板，确认研究范围和数据量，再生成带证据的报告。配置模型后可选用 AI 归纳。导出的单文件 HTML 支持断网阅读。',
              )}
            </p>
            <div className="hp-ent-chips">
              <span>{t('4 Business Templates', '4 大业务模板')}</span>
              <span>{t('Key findings', '重点发现')}</span>
              <span>{t('Offline HTML', '离线 HTML')}</span>
              <span>{t('Traceable Evidence Drawer', '可溯源证据抽屉')}</span>
            </div>
            <button
              type="button"
              className="sr-btn sr-btn--outline-light"
              onClick={() => onEnterWorkbench('/reports')}
            >
              {t('Open Report Workbench', '打开报告工作台')}
            </button>
          </div>

          <div className="hp-enterprise-mock">
            <ReportExportLiveDemo
              onLaunchReports={(tpl) => onEnterWorkbench(`/reports/new?template=${tpl}`)}
            />
          </div>
        </div>
      </section>

      {/* Capabilities / 9 Expandable Solutions Carousel (04-solutions & 16-solution-expanded) */}
      <section id="capabilities" className="hp-section">
        <div className="hp-section-top">
          <div>
            <div className="hp-eyebrow">
              {t('CAPABILITIES', '研究工具')} <span>( 9 )</span>
            </div>
            <h2 className="hp-h2-upper">
              {t('What can you investigate?', '从找资料到复核结论')}
            </h2>
          </div>
          <div className="hp-circle-controls">
            <button
              type="button"
              className="hp-circle-btn"
              onClick={() => scrollTrack(solTrackRef, -1)}
              aria-label="Scroll capabilities left"
            >
              <ArrowLeft size={18} />
            </button>
            <button
              type="button"
              className="hp-circle-btn"
              onClick={() => scrollTrack(solTrackRef, 1)}
              aria-label="Scroll capabilities right"
            >
              <ArrowRight size={18} />
            </button>
          </div>
        </div>

        <div ref={solTrackRef} className="hp-solutions-track">
          {SOLUTIONS_DATA.map((sol) => {
            const isOpen = expandedSol === sol.key;
            return (
              <article key={sol.key} className={`hp-sol-card ${isOpen ? 'expanded' : ''}`}>
                <div
                  className="sem-hatch-mint"
                  style={{ position: 'absolute', right: 0, bottom: 0, width: 320, height: 240, pointerEvents: 'none' }}
                />
                <div className="hp-sol-card-head">
                  <div>
                    <div className="hp-sol-tag">{sol.tag}</div>
                    <h3 className="hp-sol-title">{lang === 'zh' ? sol.titleZh : sol.titleEn}</h3>
                  </div>
                  <button
                    type="button"
                    className="hp-sol-toggle"
                    onClick={() => setExpandedSol(isOpen ? null : sol.key)}
                    aria-label={`${isOpen ? t('Close', '收起') : t('Details', '展开')} · ${lang === 'zh' ? sol.titleZh : sol.titleEn}`}
                    aria-expanded={isOpen}
                  >
                    <Plus size={18} />
                  </button>
                </div>

                <div className="hp-sol-body">
                  {isOpen && (
                    <div className="hp-sol-extra">
                      <p>{lang === 'zh' ? sol.descZh : sol.descEn}</p>
                      <div>
                        <button
                          type="button"
                          className="sr-btn sr-btn--dark"
                          onClick={() => (sol.route === '/focus' && onGoFeed ? onGoFeed() : onEnterWorkbench(sol.route))}
                        >
                          {t('Open Module', '打开对应面板')}
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="hp-sol-mock-frame">
                    <MiniCardVisual type={sol.chartType} />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Stats & Facts Interactive Highlight Rows (05-stats-top & 06-stats-bottom) */}
      <section id="stats" className="hp-section" style={{ paddingTop: 28 }}>
        <div className="hp-section-top">
          <div>
            <div className="hp-eyebrow">{t('WORKFLOW', '研究步骤')}</div>
            <h2 className="hp-h2-upper">
              {t('Three checks before a decision', '做决策前，先核对这三件事')}
            </h2>
          </div>
          <button
            type="button"
            className="sr-btn sr-btn--outline"
            onClick={() => onEnterWorkbench('/projects?view=list')}
          >
            {t('Open projects', '打开研究项目')}
          </button>
        </div>

        <div className="hp-stats-list">
          {STATS_DATA.map((st, idx) => (
            <div
              key={st.num + idx}
              className={`hp-stat-row ${activeStat === idx ? 'active' : ''}`}
              onMouseEnter={() => setActiveStat(idx)}
              onFocus={() => setActiveStat(idx)}
              onClick={() => onEnterWorkbench(st.route)}
              onKeyDown={activateCard}
              role="link" tabIndex={0}
            >
              <div className="hp-stat-box">
                <div className="hp-stat-arrow">
                  <ArrowUp size={56} strokeWidth={2.4} />
                </div>
                <div className="hp-stat-num-panel">
                  <div className="hp-stat-num tabular-nums">{st.num}</div>
                  <div className="hp-stat-label">{lang === 'zh' ? st.labelZh : st.labelEn}</div>
                </div>
              </div>
              <p className="hp-stat-desc">{lang === 'zh' ? st.descZh : st.descEn}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Dark Community Signal Visibility Index (07-ai-index-top & 08-ai-index-ranking) */}
      <section id="index" className="hp-index-band hp-reveal" data-hp-reveal>
        <div className="hp-index-curtain" />
        <div className="hp-index-inner">
          <div className="hp-sparkle-badge">
            <Sparkles size={38} color="var(--white)" />
          </div>
          <h2 className="hp-index-title">
            {t('News and social discussions', '行业资讯与社媒讨论')}
          </h2>
          <p className="hp-index-sub">
            {t(
              'Choose a topic to see the available sources and their most recent updates.',
              '选择感兴趣的频道，查看当前已收录的内容、来源和最近更新时间。',
            )}
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              type="button"
              className="sr-btn sr-btn--wisteria"
              onClick={() => onEnterWorkbench('/explore')}
            >
              {t('Explore discussions', '探索社媒讨论')} <ArrowUpRight size={16} />
            </button>
            <button
              type="button"
              className="sr-btn sr-btn--outline-light"
              onClick={() => onGoFeed?.()}
            >
              {t('Browse Signal Focus', '进入信息聚焦')} <ArrowUpRight size={16} />
            </button>
          </div>

          <div className="hp-channel-showcase">
            <div className="hp-ch-head">
              <div>
                <div className="hp-ch-eyebrow">{t('BROWSE SOURCES', '按内容类型浏览')}</div>
                <h3>{t('Choose a channel', '选择想看的频道')}</h3>
              </div>
              <div className="hp-ch-filters" role="tablist" aria-label={t('Filter channels', '筛选信息阵地类型')}>
                {[
                  { id: 'all' as const, label: t('All (5)', '全部阵地 (5)') },
                  { id: 'news' as const, label: t('Curated News (4)', '一手资讯与媒体 (4)') },
                  { id: 'social' as const, label: t('Social & Archive (1)', '社媒与社区归档 (1)') },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={channelFilter === tab.id}
                    className={`hp-ch-filter-btn ${channelFilter === tab.id ? 'active' : ''}`}
                    onClick={() => setChannelFilter(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className={`hp-ch-grid ${channelFilter !== 'all' ? 'is-filtered' : ''}`}>
              {CHANNEL_PREVIEW_GROUPS.filter((g) => channelFilter === 'all' || g.category === channelFilter).map((item) => (
                <article
                  key={item.id}
                  role="link" tabIndex={0} onKeyDown={activateCard}
                  className={`hp-ch-card ${item.wide && channelFilter === 'all' ? 'hp-ch-card--wide' : ''}`}
                  style={{ '--ch-accent': item.accent, '--ch-tint': item.tint } as React.CSSProperties}
                  onClick={() => (item.action === 'focus' && onGoFeed ? onGoFeed(item.id === 'science-frontier' ? 'science' : item.id) : onEnterWorkbench('/explore?platform=reddit'))}
                >
                  <div className="hp-ch-card-top">
                    <div className="hp-ch-illus" style={{ background: item.tint }}>
                      <ChannelCardIllustration id={item.id} accent={item.accent} />
                    </div>
                    <div className="hp-ch-titles">
                      <div className="hp-ch-badge-row">
                        <span className="hp-ch-badge" style={{ color: item.accent, background: item.tint }}>
                          {lang === 'zh' ? item.badgeZh : item.badgeEn}
                        </span>
                        <span className="hp-ch-status">
                          <i style={{ background: item.accent }} />
                          {t('Browse', '查看范围')}
                        </span>
                      </div>
                      <h4>{lang === 'zh' ? item.titleZh : item.titleEn}</h4>
                    </div>
                  </div>

                  <p className="hp-ch-desc">{lang === 'zh' ? item.descZh : item.descEn}</p>

                  <div className="hp-ch-tags">
                    {(lang === 'zh' ? item.tagsZh : item.tagsEn).map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>

                  <div className="hp-ch-foot">
                    <span>{lang === 'zh' ? item.footZh : item.footEn}</span>
                    <span className="hp-ch-go">
                      {item.action === 'focus' ? t('View Focus', '进入聚焦') : t('Explore', '立即探索')}
                      <ArrowUpRight size={13} />
                    </span>
                  </div>
                </article>
              ))}
            </div>

            <div className="hp-ch-bottom-bar">
              <div className="hp-ch-flow">
                <span>① {t('Multi-source deduplication', '多源去重聚合')}</span>
                <span className="hp-ch-flow-sep">→</span>
                <span>② {t('Tiered credibility & rising terms', '来源分级与热词升温')}</span>
                <span className="hp-ch-flow-sep">→</span>
                <span>③ {t('One-click briefing or deep explore', '一键转行业简报或智能探索')}</span>
              </div>
              <span className="hp-ch-live-note">
                {t('Availability depends on your sources and access', '各频道的内容取决于已接入来源和访问权限')}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Resources Horizontal Carousel (10-resources) */}
      <section className="hp-section hp-reveal" data-hp-reveal style={{ paddingTop: 12 }}>
        <div className="hp-section-top">
          <div>
            <div className="hp-eyebrow">
              {t('START WITH A QUESTION', '从示例开始')} <span>( {RESOURCES_DATA.length} )</span>
            </div>
            <h2 className="hp-h2-upper">
              {t('Try a category in the workbench', '选一个品类，带着问题进入工作台')}
            </h2>
          </div>
          <div className="hp-circle-controls">
            <button
              type="button"
              className="hp-circle-btn"
              onClick={() => scrollTrack(resTrackRef, -1)}
              aria-label="Scroll resources left"
            >
              <ArrowLeft size={18} />
            </button>
            <button
              type="button"
              className="hp-circle-btn"
              onClick={() => scrollTrack(resTrackRef, 1)}
              aria-label="Scroll resources right"
            >
              <ArrowRight size={18} />
            </button>
          </div>
        </div>

        <div ref={resTrackRef} className="hp-resources-track">
          {RESOURCES_DATA.map((res, idx) => (
            <article
              key={idx}
              className="hp-res-card"
              role="link" tabIndex={0} onKeyDown={activateCard}
              onClick={() => onEnterWorkbench(res.route)}
            >
              <div
                className="hp-res-cover"
                style={{
                  background:
                    res.tone === 'dark'
                      ? 'var(--dark-section-bg)'
                      : res.tone === 'wisteria'
                        ? 'var(--res-wisteria-bg)'
                        : 'var(--res-opal-bg)',
                  color:
                    res.tone === 'dark'
                      ? 'var(--white)'
                      : res.tone === 'wisteria'
                        ? 'var(--on-accent)'
                        : 'var(--ink)',
                  padding: 24,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <SiftlineLogo size={20} fontSize={14} />
                  <span style={{ fontSize: 11, fontWeight: 700, opacity: 0.7 }}>0{idx + 1}</span>
                </div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 600, lineHeight: 1.15 }}>
                  {res.tags[0]}
                </div>
              </div>
              <h3>{lang === 'zh' ? res.titleZh : res.titleEn}</h3>
              <p>{lang === 'zh' ? res.descZh : res.descEn}</p>
              <div className="hp-res-tags">
                {res.tags.map((tg) => (
                  <span key={tg}>{tg}</span>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Signature Semrush Footer (11-footer) */}
      {!embedded && (
      <footer className="hp-footer">
        <div className="hp-footer-grid">
          <div className="hp-footer-cta">
            <h3>{t('Get started with Siftline today', '立即开始使用 Siftline 工作台')}</h3>
            <p>
              {t(
                'Explore stored-sample projects, thread trees, and source budgets right in the browser.',
                '无需等待后端部署即可预览项目监测、评论树与渠道预算全景。',
              )}
            </p>
            <button
              type="button"
              className="sr-btn sr-btn--wisteria"
              onClick={() => onEnterWorkbench('/projects')}
            >
              {t('Open Live Workbench', '进入信息工作台')}
            </button>
          </div>

          <div className="hp-footer-col">
            <h5>{t('Workbench', '核心工作台')}</h5>
            <ul>
              <li><button onClick={() => onEnterWorkbench('/projects')}>{t('Monitoring Projects', '监测项目面板')}</button></li>
              <li><button onClick={() => onEnterWorkbench('/content')}>{t('Content Explorer', '内容检索与评论树')}</button></li>
              <li><button onClick={() => onEnterWorkbench('/sources')}>{t('Sources & Budgets', '来源采集与预算')}</button></li>
              <li><button onClick={() => onEnterWorkbench('/workspace')}>{t('Personal Workspace', '个人查询与批注')}</button></li>
            </ul>
          </div>

          <div className="hp-footer-col">
            <h5>{t('Collection Ops', '采集管道')}</h5>
            <ul>
              <li><button onClick={() => onEnterWorkbench('/sources')}>Reddit · kaix / red_crawler</button></li>
              <li><button onClick={() => onEnterWorkbench('/sources')}>X · twitterapis / scrapebadger</button></li>
              <li><button onClick={() => onEnterWorkbench('/sources')}>Bluesky AppView</button></li>
              <li><button onClick={() => onEnterWorkbench('/sources')}>Push Ingest (external_ingest)</button></li>
            </ul>
          </div>

          <div className="hp-footer-col">
            <h5>{t('Access & Security', '鉴权与契约')}</h5>
            <ul>
              <li><button onClick={() => onOpenAuth('login')}>{t('Sign In (app_session)', '会话登录')}</button></li>
              <li><button onClick={() => onOpenAuth('register')}>{t('Invite Registration', '邀请码注册')}</button></li>
              <li><button onClick={() => onEnterWorkbench('/settings')}>{t('Machine API Keys', '机器 API 密钥')}</button></li>
              <li><button onClick={() => setSwitcherOpen(true)}>{t('Logo Explorer (30)', '图标切换器 (30)')}</button></li>
              <li><button onClick={() => setStudioOpen(true)}>{t('Color Palette Studio', '配色替换工作台')}</button></li>
            </ul>
          </div>

          <div className="hp-footer-col">
            <h5>{t('Language', '界面语言')}</h5>
            <ul>
              <li><button onClick={() => setLang('en')}>English (US)</button></li>
              <li><button onClick={() => setLang('zh')}>简体中文 (ZH)</button></li>
            </ul>
          </div>
        </div>

        <div className="hp-footer-legal">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <SiftlineLogo size={22} fontSize={16} />
            <span>© 2026 SIFTLINE · Contract-aligned Frontend Prototype (prod@dd2feb2)</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            <span>Active Mark: {activeLogo.num} / {activeLogo.name}</span>
            <button
              type="button"
              className="hp-lang-chip"
              onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
            >
              {lang === 'en' ? 'English ▾' : '简体中文 ▾'}
            </button>
          </div>
        </div>

        <div className="hp-footer-wordmark-band">
          <div className="hp-footer-lines" />
          <div className="hp-giant-wordmark">SIFTLINE</div>
        </div>
      </footer>
      )}
    </div>
  );
}
