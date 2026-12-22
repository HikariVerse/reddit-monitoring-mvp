import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Layers,
  Sparkles,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n/translations';

interface ExploreDemoScenario {
  key: string;
  labelZh: string;
  labelEn: string;
  query: string;
  sourceZh: string;
  sourceEn: string;
  matched: string;
  analyzed: string;
  trendPath: string;
  peakLabelZh: string;
  peakLabelEn: string;
  bars: Array<{ labelZh: string; labelEn: string; pct: number; count: string }>;
  topics: string[];
  evidenceId: string;
  evidenceCommunity: string;
  evidenceQuoteZh: string;
  evidenceQuoteEn: string;
}

const EXPLORE_SCENARIOS: ExploreDemoScenario[] = [
  {
    key: 'open-ear',
    labelZh: '开放式耳机',
    labelEn: 'Open-Ear Audio',
    query: '"open ear" OR shokz OR openfit',
    sourceZh: 'Reddit 历史讨论',
    sourceEn: 'Reddit archive',
    matched: '780',
    analyzed: '721',
    trendPath: 'M 10 66 L 44 58 L 78 62 L 112 42 L 148 48 L 184 26 L 224 34',
    peakLabelZh: '长时舒适 · 负面仅 8.5%',
    peakLabelEn: 'All-day comfort · 8.5% neg',
    bars: [
      { labelZh: 'Shokz 品牌心智与型号对比', labelEn: 'Shokz brand & model comparison', pct: 88, count: '214' },
      { labelZh: '运动稳固性与环境感知', labelEn: 'Sport stability & awareness', pct: 68, count: '162' },
      { labelZh: '通勤嘈杂环境隔音预期', labelEn: 'Commute ambient noise', pct: 46, count: '98' },
    ],
    topics: ['Shokz 品牌心智', '骨传导技术', 'OpenFit 对比', '100–200 美元带'],
    evidenceId: 'E-01',
    evidenceCommunity: 'r/running',
    evidenceQuoteZh: '“长跑 15 公里耳朵完全无压迫感，能清楚听到后方自行车铃声，比入耳式安全太多。”',
    evidenceQuoteEn: '"Zero ear fatigue after 15km runs and I can still hear bikes approaching behind me."',
  },
  {
    key: 'power-station',
    labelZh: '便携式储能',
    labelEn: 'Power Stations',
    query: '"power station" OR ecoflow OR jackery',
    sourceZh: '历史讨论 · 92 天',
    sourceEn: 'Archive · 92 days',
    matched: '2,721',
    analyzed: '2,375',
    trendPath: 'M 10 62 L 44 50 L 78 46 L 112 52 L 148 30 L 184 36 L 224 22',
    peakLabelZh: '常态化刚需 · 42.7% 未定品牌',
    peakLabelEn: 'Steady demand · 42.7% undecided',
    bars: [
      { labelZh: 'EcoFlow 电池扩容与光伏配比', labelEn: 'EcoFlow expansion & solar', pct: 92, count: '691' },
      { labelZh: '逆变器带载兼容与过热保护', labelEn: 'Inverter load & thermal safety', pct: 64, count: '412' },
      { labelZh: 'App 固件连接与整套成本', labelEn: 'App firmware & total kit cost', pct: 48, count: '305' },
    ],
    topics: ['EcoFlow 扩容', 'Jackery 太阳能', 'Bluetti 方案', '过热安全'],
    evidenceId: 'E-04',
    evidenceCommunity: 'r/SolarDIY',
    evidenceQuoteZh: '“房车露营选 2kWh 主机一定要看太阳能板接口电压上限，整套算下来比单机贵 35%。”',
    evidenceQuoteEn: '"Always check solar input voltage ceilings before picking a 2kWh unit for RV camping."',
  },
  {
    key: 'robot-vacuum',
    labelZh: '扫地机退货归因',
    labelEn: 'Robot Vacuum VOC',
    query: '"robot vacuum" OR roborock OR dreame',
    sourceZh: 'Reddit 历史归档 · 90 天',
    sourceEn: 'Reddit archive · 90d',
    matched: '1,480',
    analyzed: '1,210',
    trendPath: 'M 10 68 L 44 60 L 78 55 L 112 46 L 148 24 L 184 36 L 224 28',
    peakLabelZh: '避障与基站维护为退货主因',
    peakLabelEn: 'Obstacle & dock issues lead returns',
    bars: [
      { labelZh: '毛发缠绕与避障误判退货', labelEn: 'Hair tangle & obstacle misses', pct: 86, count: '348' },
      { labelZh: '基站异味、漏水与耗材成本', labelEn: 'Dock odor, leaks & consumables', pct: 64, count: '261' },
      { labelZh: '地图丢失与 App 断连体验', labelEn: 'Map reset & app disconnects', pct: 45, count: '179' },
    ],
    topics: ['Roborock 对比', '防缠绕主刷', '基站清洁维护', '$350–650 价格带'],
    evidenceId: 'E-02',
    evidenceCommunity: 'r/RobotVacuums',
    evidenceQuoteZh: '“清扫吸力很满意，但长毛地毯上反复误判线缆且滚刷缠毛难拆洗，最终还是在 30 天内退货了。”',
    evidenceQuoteEn: '"Suction is great, but cable misses on thick rugs and tangled rollers made me return it within 30 days."',
  },
];

export function ExploreLiveDemoWidget({
  onExploreTopic,
}: {
  onExploreTopic: (query: string) => void;
}) {
  const { lang, t } = useI18n();
  const [idx, setIdx] = useState(0);
  const [stage, setStage] = useState(2);
  const [showEvidence, setShowEvidence] = useState(false);

  const active = EXPLORE_SCENARIOS[idx];

  useEffect(() => {
    const t0 = window.setTimeout(() => setStage(0), 0);
    const t1 = window.setTimeout(() => setStage(1), 380);
    const t2 = window.setTimeout(() => setStage(2), 820);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [idx]);

  const stages = [
    t('1. Find discussions', '① 查找讨论'),
    t('2. Group issues', '② 归纳问题'),
    t('3. Check evidence', '③ 回看原文'),
  ];

  return (
    <div
      className="hp-promo-widget hp-demo-explore"

    >
      <div className="hp-widget-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="hp-live-dot" aria-hidden="true" />
          <h3>{t('Exploration example · simulated data', '探索示例 · 模拟数据')}</h3>
        </div>
        <div className="hp-widget-tabs" role="group" aria-label={t('Demo research topics', '演示研究主题')}>
          {EXPLORE_SCENARIOS.map((sc, i) => (
            <button
              key={sc.key}
              type="button"
              aria-pressed={idx === i}
              className={`hp-widget-tab ${idx === i ? 'active' : ''}`}
              onClick={() => {
                setIdx(i);
                setShowEvidence(false);
              }}
            >
              {lang === 'zh' ? sc.labelZh : sc.labelEn}
            </button>
          ))}
        </div>
      </div>

      {/* Animated Pipeline Progress Strip */}
      <div className="hp-demo-pipeline" aria-label={t('Exploration stages', '智能探索阶段')}>
        {stages.map((lbl, i) => (
          <div key={lbl} className={`hp-pipe-step ${stage >= i ? 'is-done' : ''} ${stage === i ? 'is-active' : ''}`}>
            <span className="hp-pipe-dot" />
            <span>{lbl}</span>
          </div>
        ))}
        <span className="hp-demo-source-pill">{lang === 'zh' ? active.sourceZh : active.sourceEn}</span>
      </div>

      {/* Animated Trend + Ranked Pain Bars */}
      <div className="hp-demo-explore-grid">
        <div className="hp-demo-panel">
          <div className="hp-demo-panel-head">
            <span>{t('Analyzed / matched', '分析数 / 命中数')}</span>
            <strong style={{ color: 'var(--teal)' }}>
              {active.analyzed} / {active.matched}
            </strong>
          </div>
          <svg viewBox="0 0 236 84" className="hp-demo-svg" aria-hidden="true">
            <line x1="8" y1="18" x2="228" y2="18" stroke="#eef1ef" />
            <line x1="8" y1="44" x2="228" y2="44" stroke="#eef1ef" />
            <line x1="8" y1="70" x2="228" y2="70" stroke="#eef1ef" />
            <path
              key={active.key}
              d={active.trendPath}
              fill="none"
              stroke="var(--purple)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="hp-svg-draw"
            />
            <circle cx="184" cy={active.key === 'open-ear' ? 26 : active.key === 'power-station' ? 36 : 38} r="4" fill="var(--teal)" className="hp-svg-pulse-dot" />
          </svg>
          <div className="hp-demo-panel-foot">
            <span>{lang === 'zh' ? active.peakLabelZh : active.peakLabelEn}</span>
          </div>
        </div>

        <div className="hp-demo-panel">
          <div className="hp-demo-panel-head">
            <span>{t('Common topics & pain points', '高频话题与痛点')}</span>
          </div>
          <div className="hp-demo-bars">
            {active.bars.map((bar) => (
              <div key={bar.labelZh} className="hp-demo-bar-row">
                <div className="hp-demo-bar-meta">
                  <span>{lang === 'zh' ? bar.labelZh : bar.labelEn}</span>
                  <b>{bar.count}</b>
                </div>
                <div className="hp-demo-bar-track">
                  <div
                    className="hp-demo-bar-fill"
                    style={{ width: stage >= 1 ? `${bar.pct}%` : '14%' }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Topic Pills + Interactive Evidence Drawer Peek */}
      <div className="hp-demo-foot-row">
        <div className="hp-demo-topic-pills">
          {active.topics.map((tp) => (
            <span key={tp} className="hp-demo-topic-chip">
              {tp}
            </span>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            className={`hp-demo-ev-btn ${showEvidence ? 'active' : ''}`}
            aria-expanded={showEvidence}
            onClick={() => setShowEvidence((v) => !v)}
          >
            {active.evidenceId} {t('Example', '示例原文')}
          </button>
          <button
            type="button"
            className="hp-demo-go-btn"
            onClick={() => onExploreTopic(active.query)}
          >
            <Sparkles size={12} />
            <span>{t('Explore topic', '带入探索')}</span>
          </button>
        </div>
      </div>

      {showEvidence && (
        <div className="hp-demo-ev-popover" role="region" aria-label={t('Sample traceable evidence', '可溯源原声示例')}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--teal)' }}>
              {active.evidenceId} · {active.evidenceCommunity} · {t('Fictional excerpt', '模拟摘录')}
            </span>
            <button type="button" className="hp-demo-close" onClick={() => setShowEvidence(false)} aria-label={t('Close example', '关闭示例')}>
              <X size={12} />
            </button>
          </div>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--ink)' }}>
            {lang === 'zh' ? active.evidenceQuoteZh : active.evidenceQuoteEn}
          </p>
        </div>
      )}
    </div>
  );
}

interface ReportDemoTemplate {
  id: 'industry' | 'commerce' | 'social' | 'custom';
  labelZh: string;
  labelEn: string;
  accent: string;
  tint: string;
  titleZh: string;
  titleEn: string;
  sampleKpi: string;
  chaptersKpi: string;
  evidenceKpi: string;
  summaryZh: string;
  summaryEn: string;
  actionZh: string;
  actionEn: string;
  evTitleEn: string;
  evQuoteEn: string;
  evTitleZh: string;
  evQuoteZh: string;
}

const REPORT_TEMPLATES: ReportDemoTemplate[] = [
  {
    id: 'commerce',
    labelZh: '电商市场研究',
    labelEn: 'E-Commerce',
    accent: '#287f75',
    tint: '#e6f3ef',
    titleZh: '开放式耳机全球用户痛点与口碑研究',
    titleEn: 'Global Open-Ear Audio Pain Points & Sentiment',
    sampleKpi: '721 条',
    chaptersKpi: '11 章',
    evidenceKpi: '27 条',
    summaryZh: '核心动因聚焦长时舒适与环境感知，负面仅 8.5%；机会在于运动稳固卖点与 $100–200 中高端对比测评转化。',
    summaryEn: 'Comfort and situational awareness drive demand (8.5% neg); opportunity lies in $100–200 comparison reviews.',
    actionZh: '【高优先级】详情页首屏改为长时舒适 + 环境感知，强化通勤隔音预期管理',
    actionEn: '[High Priority] Lead PDP with all-day comfort + ambient awareness messaging.',
    evTitleEn: 'E-01 · Running · Fit',
    evQuoteEn: '“Open-ear headphones felt comfortable throughout my run. On the subway I could hear the background noise.”',
    evTitleZh: 'E-01 · r/running · Shokz 佩戴对比',
    evQuoteZh: '“相比入耳式耳机，开放式佩戴在半马训练中零胀痛，但地铁通勤时需接受轻微环境底噪。”',
  },
  {
    id: 'industry',
    labelZh: '行业情报简报',
    labelEn: 'Industry Brief',
    accent: '#3c70a8',
    tint: '#eaf1fa',
    titleZh: '海外消费电子与跨境零售新品趋势周报',
    titleEn: 'Overseas Consumer Hardware & Retail Weekly Brief',
    sampleKpi: '45 事件',
    chaptersKpi: '7 章',
    evidenceKpi: '12 条',
    summaryZh: '多源去重聚合 5 个独立信源，提炼海外消费电子新品发布节奏、关税与物流变化及平台政策动向，支持日/周周期产出。',
    summaryEn: 'Deduplicated across 5 sources covering consumer hardware launches, cross-border retail shifts, and weekly digests.',
    actionZh: '【高优先级】旺季大促前 6 周锁定竞品新品卖点，提前准备差异化详情页与赠品策略',
    actionEn: '[High Priority] Benchmark rival launches 6 weeks before peak season and update PDP value props.',
    evTitleEn: 'E-05 · Consumer hardware review',
    evQuoteEn: '“Shoppers are comparing total bundle cost and warranty length rather than headline wattage alone.”',
    evTitleZh: 'E-05 · 消费电子评测 · 渠道与新品动态',
    evQuoteZh: '“欧美消费者越来越关注整套配件总价与质保周期，单纯堆参数对高客单品类的转化拉动明显减弱。”',
  },
  {
    id: 'social',
    labelZh: '社媒舆情洞察',
    labelEn: 'Social Listening',
    accent: '#7463a5',
    tint: '#f0edf8',
    titleZh: '扫地机器人海外口碑分化与退货舆情复盘',
    titleEn: 'Robot Vacuum Overseas Sentiment & Return Drivers',
    sampleKpi: '1,210 条',
    chaptersKpi: '10 章',
    evidenceKpi: '19 条',
    summaryZh: '聚焦 Roborock / Dreame / Eufy 跨社区口碑对比，量化毛发防缠绕、基站异味与地毯识别等高频退货诱因。',
    summaryEn: 'Cross-community brand comparison quantifying anti-tangle brush, dock hygiene, and carpet detection return triggers.',
    actionZh: '【高优先级】详情页补充长毛地毯适配边界与 2 分钟防缠清理教程，目标压降相关退货率 2–3%',
    actionEn: '[High Priority] Clarify thick-rug boundaries on PDP and add brush-care guide to cut avoidable returns.',
    evTitleEn: 'E-02 · r/RobotVacuums · Return feedback',
    evQuoteEn: '“Loved the mapping speed, but the roller tangled every week with two dogs and the dock smelled after a month.”',
    evTitleZh: 'E-02 · r/RobotVacuums · 养宠家庭退货反馈',
    evQuoteZh: '“建图很快但家里养了两只狗每周都要剪滚刷毛发，加上污水箱一个月后有异味，最后只能退货换新款。”',
  },
  {
    id: 'custom',
    labelZh: '自定义研究报告',
    labelEn: 'Custom Report',
    accent: '#a5773e',
    tint: '#f8f0e4',
    titleZh: '便携式户外储能电源全维度定制研究',
    titleEn: 'Portable Power Station Custom Deep-Dive',
    sampleKpi: '2,375 条',
    chaptersKpi: '13 章',
    evidenceKpi: '17 条',
    summaryZh: '自由编排 13 个分析模块，覆盖 EcoFlow / Jackery / Bluetti 品牌声量、热安全痛点与 42.7% 未定品牌选品流量。',
    summaryEn: '13 custom modules covering EcoFlow, Jackery & Bluetti share of voice, safety, and undecided buyers.',
    actionZh: '【高优先级】将端口带载兼容性设为售前红线，用整套系统成本替代单机比价',
    actionEn: '[High Priority] Make port load compatibility a pre-sales guardrail and bundle kit pricing.',
    evTitleEn: 'E-04 · Solar panel compatibility',
    evQuoteEn: '“I want to check the solar panel compatibility chart before deciding which power station to buy.”',
    evTitleZh: 'E-04 · r/SolarDIY · 品牌扩容对比',
    evQuoteZh: '“近一半发帖者在预算区间内尚未锁定品牌，清晰的太阳板兼容表直接决定下单转化。”',
  },
];

export function ReportExportLiveDemo({
  onLaunchReports,
}: {
  onLaunchReports: (template: ReportDemoTemplate['id']) => void;
}) {
  const { lang, t } = useI18n();
  const [tplIdx, setTplIdx] = useState(0);
  const [stepIdx, setStepIdx] = useState(3);
  const [previewTheme, setPreviewTheme] = useState<'light' | 'sepia' | 'dark'>('light');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const tpl = REPORT_TEMPLATES[tplIdx];

  useEffect(() => {
    const t0 = window.setTimeout(() => setStepIdx(0), 0);
    const t1 = window.setTimeout(() => setStepIdx(1), 420);
    const t2 = window.setTimeout(() => setStepIdx(2), 900);
    const t3 = window.setTimeout(() => setStepIdx(3), 1380);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [tplIdx]);

  const title = lang === 'zh' ? tpl.titleZh : tpl.titleEn;
  const excerptTitle = lang === 'zh' ? tpl.evTitleZh : tpl.evTitleEn;
  const excerpt = lang === 'zh' ? tpl.evQuoteZh : tpl.evQuoteEn;
  const metrics = [
    [t('Analyzed', '有效样本'), tpl.sampleKpi],
    [t('Sections', '研究章节'), tpl.chaptersKpi],
    [t('Evidence', '原文证据'), tpl.evidenceKpi],
  ].map(([label, value]) => [label, lang === 'zh' ? value : value.split(' ')[0]]);
  const downloadExample = () => {
    const doc = document.implementation.createHTMLDocument(title);
    doc.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    const charset = doc.createElement('meta');
    charset.setAttribute('charset', 'utf-8');
    doc.head.prepend(charset);
    const viewport = doc.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1';
    doc.head.append(viewport);
    const style = doc.createElement('style');
    const [paper, ink, accent] = previewTheme === 'dark' ? ['#182722', '#f3f6ef', '#d7f37f']
      : previewTheme === 'sepia' ? ['#fbf4df', '#453829', '#846019'] : ['#ffffff', '#1f2a24', '#176658'];
    style.textContent = `body{max-width:720px;margin:auto;padding:6vw;background:${paper};color:${ink};font:17px/1.8 system-ui,sans-serif;overflow-wrap:anywhere}
      h1{line-height:1.3;font-size:clamp(26px,5vw,42px)}h2,header{font-size:16px;color:${accent};margin-top:2em}
      blockquote,aside{margin:1rem 0;padding:1em;border-left:4px solid ${accent};background:#899d901a}footer{font-size:14px;border-top:1px solid;margin-top:2em;padding-top:1em}`;
    doc.head.append(style);
    const add = (tag: string, content: string) => {
      const el = doc.createElement(tag);
      el.textContent = content;
      doc.body.append(el);
    };
    add('header', 'SIFTLINE · ' + t('Example excerpt · simulated data', '报告样例摘页 · 模拟数据'));
    add('h1', title);
    add('aside', t('This example illustrates the layout. The figures and quote are fictional. No account data is included.',
      '本页演示报告结构。数字与引文均为模拟内容，不含账号数据，不可用于市场判断。'));
    add('p', metrics.map(row => row.join(' ')).join('    ·    '));
    add('h2', t('Example finding', '示例发现'));
    add('p', lang === 'zh' ? tpl.summaryZh : tpl.summaryEn);
    add('h2', t('Suggested check', '待验证的建议'));
    add('p', lang === 'zh' ? tpl.actionZh : tpl.actionEn);
    add('h2', excerptTitle);
    add('blockquote', excerpt);
    add('footer', t('Single-page example. Create a report in the workbench to review actual samples.', '此文件仅为单页示例。在工作台创建报告后，可核对实际样本。'));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['<!doctype html>', doc.documentElement.outerHTML], { type: 'text/html;charset=utf-8' }));
    link.download = `SIFTLINE-example-${tpl.id}-${lang}.html`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };

  const flowSteps = [
    t('Discover', '① 发现资料'),
    t('Analyze', '② 分析样本'),
    t('Review', '③ 复核证据'),
    t('Export HTML', '④ 离线交互 HTML'),
  ];

  return (
    <div
      className="hp-enterprise-app hp-report-demo"

    >
      {/* Left dark rail matching original enterprise mock */}
      <div className="hp-ent-rail" aria-hidden="true">
        <div className="hp-ent-rail-dot" style={{ background: tpl.accent }} />
        <Layers size={16} />
        <FileText size={16} />
        <Download size={16} />
      </div>

      <div className="hp-ent-body hp-report-demo-body">
        {/* Top Template Selector + Mini Theme Toggle */}
        <div className="hp-rd-topbar">
          <div className="hp-rd-tpl-tabs" role="group" aria-label={t('Report templates', '报告场景模板')}>
            {REPORT_TEMPLATES.map((item, i) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={tplIdx === i}
                className={`hp-rd-tpl-btn ${tplIdx === i ? 'active' : ''}`}
                style={tplIdx === i ? { borderColor: item.accent, background: item.tint, color: item.accent } : undefined}
                onClick={() => {
                  setTplIdx(i);
                  setDrawerOpen(false);
                }}
              >
                {lang === 'zh' ? item.labelZh : item.labelEn}
              </button>
            ))}
          </div>

          <div className="hp-rd-theme-pills" aria-label={t('Offline HTML theme preview', '离线报告阅读主题演示')}>
            {(['light', 'sepia', 'dark'] as const).map((th) => (
              <button
                key={th}
                type="button"
                className={`hp-rd-th-btn ${previewTheme === th ? 'active' : ''}`}
                aria-pressed={previewTheme === th}
                onClick={() => setPreviewTheme(th)}
              >
                {th === 'light' ? t('Light', '浅色') : th === 'sepia' ? t('Sepia', '纸感') : t('Dark', '深色')}
              </button>
            ))}
          </div>
        </div>

        {/* Animated 4-Stage Report Generation Pipeline */}
        <div className="hp-rd-stepper">
          {flowSteps.map((st, i) => (
            <div key={st} className={`hp-rd-step ${stepIdx >= i ? 'done' : ''} ${stepIdx === i ? 'current' : ''}`}>
              <CheckCircle2 size={11} />
              <span>{st}</span>
            </div>
          ))}
        </div>

        {/* Live Offline Interactive HTML Paper Preview */}
        <div className={`hp-rd-paper hp-rd-paper--${previewTheme}`} style={{ borderTopColor: tpl.accent }}>
          <div className="hp-rd-paper-head">
            <div style={{ minWidth: 0 }}>
              <div className="hp-rd-eyebrow" style={{ color: tpl.accent }}>
                {lang === 'zh' ? tpl.labelZh : tpl.labelEn} · {t('Example · simulated data', '报告示例 · 模拟数据')}
              </div>
              <h4 className="hp-rd-title">{title}</h4>
            </div>
            <button
              type="button"
              className="hp-rd-export-btn"
              style={{ background: tpl.accent }}
              onClick={downloadExample}
            >
              <Download size={12} />
              <span>{t('Download sample page', '下载样例摘页')}</span>
            </button>
          </div>

          {/* KPI Ribbon */}
          <div className="hp-rd-kpis">
            {metrics.map(([label, value]) => <div className="hp-rd-kpi" key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>)}
          </div>

          {/* BLUF Executive Summary Callout */}
          <div className="hp-rd-callout" style={{ borderLeftColor: tpl.accent }}>
            <p>{lang === 'zh' ? tpl.summaryZh : tpl.summaryEn}</p>
          </div>

          {/* Action Recommendation + Interactive Evidence Drawer Toggle */}
          <div className="hp-rd-bottom">
            <div className="hp-rd-action-pill">
              {lang === 'zh' ? tpl.actionZh : tpl.actionEn}
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="hp-rd-ev-trigger"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen((v) => !v)}
              >
                {t('View excerpt', '查看模拟摘录')}
              </button>
              <button
                type="button"
                className="hp-rd-try-btn"
                onClick={() => onLaunchReports(tpl.id)}
              >
                {t('Try Template →', '体验模板 →')}
              </button>
            </div>
          </div>

          {/* Animated Slide-Over Mini Evidence Drawer */}
          {drawerOpen && (
            <div className="hp-rd-drawer" role="region" aria-label={t('Evidence drawer preview', '原文证据抽屉预览')}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <strong style={{ fontSize: 11.5, color: tpl.accent }}>{excerptTitle}</strong>
                <button type="button" className="hp-demo-close" onClick={() => setDrawerOpen(false)} aria-label={t('Close example', '关闭示例')}>
                  <X size={12} />
                </button>
              </div>
              <p style={{ margin: 0, fontSize: 11.5, lineHeight: 1.5 }}>{excerpt}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
