import { useMemo, useState } from 'react';
import { Check, Plus, Sparkles, Wand2, X } from 'lucide-react';
import type { ReportTemplateType } from '../../api/reports';
import type { ResearchRetrievalPlan } from '../../../../../packages/contracts/src/retrieval';
import { queryMeanings } from '../../../../../packages/contracts/src/search-meanings';
import { useI18n } from '@/i18n/translations';

interface IntentSuggestion {
  template: ReportTemplateType;
  templateLabel: string;
  reason: string;
  focusSuggestions: string[];
  suggestedTerms: string[];
}

const BILINGUAL_EXPANSIONS: readonly { match: RegExp; terms: string[] }[] = [
  { match: /\bchatgpt\b|openai/i, terms: ['OpenAI', 'GPT-4o', 'GPT-5', 'ChatGPT Plus', 'Claude', 'AI 助手'] },
  { match: /\bclaude\b|anthropic/i, terms: ['Anthropic', 'Claude Code', 'Sonnet', 'Opus', 'ChatGPT'] },
  { match: /\bdeepseek\b/i, terms: ['DeepSeek R1', 'DeepSeek V3', '开源大模型', '推理模型'] },
  { match: /\bheadphone|earbud|耳机|开放式耳机/i, terms: ['open-ear', 'ANC', '降噪', '佩戴舒适度', '续航', '音质'] },
  { match: /\bpower\s*bank|充电宝|便携电源/i, terms: ['portable charger', 'MagSafe', '快充', '容量', '发热', 'Anker'] },
  { match: /\bkeyboard|键盘|机械键盘/i, terms: ['mechanical keyboard', 'hot-swap', '轴体', '手感', '客制化', '无线延迟'] },
  { match: /\bvacuum|扫地机器人|洗地机/i, terms: ['robot vacuum', 'Roborock', 'Dreame', '避障', '吸力', '自清洁'] },
  { match: /\bshoe|跑鞋|越野跑鞋/i, terms: ['running shoes', 'sizing', '宽楦', '缓震', '耐磨', '退换货'] },
];

function analyzeReportIntent(topic: string, focus: string, isEn: boolean): IntentSuggestion | null {
  const raw = `${topic} ${focus}`.trim();
  if (raw.length < 2) return null;
  const subject = topic.trim() || (isEn ? 'this topic' : '该主题');

  let template: ReportTemplateType = 'commerce';
  let templateLabel = isEn ? 'E-Commerce Market Study' : '电商市场研究';
  let reason = isEn
    ? 'Detected product/category research intent — focus on demand, pain points, pricing bands, and competitor comparisons.'
    : '识别到产品/品类研究主题，推荐重点分析用户需求、痛点、价格带与竞品对比';
  let focusSuggestions = isEn
    ? [
        `Map core usage scenarios, recurring pain points, and purchase blockers for ${subject}`,
        `Compare ${subject} against top competitors on sentiment, durability, and price sensitivity`,
      ]
    : [
        `梳理 ${subject} 的核心使用场景、高频吐槽痛点与购买顾虑`,
        `对比 ${subject} 与主要竞品的口碑差异与价格敏感度`,
      ];

  if (/简报|日报|周报|行业|资讯|发布|动态|政策|趋势|release|brief|industry|news|policy/i.test(raw)) {
    template = 'industry';
    templateLabel = isEn ? 'Industry Briefing' : '行业情报简报';
    reason = isEn
      ? 'Detected industry/news tracking intent — organize by event clusters, timeline, and key shifts.'
      : '识别到行业动态/事件追踪意图，推荐按资讯事件归并、时间线与核心变化组织报告';
    focusSuggestions = isEn
      ? [
          `Summarize recent launches, industry shifts, and media coverage around ${subject}`,
          `Track major releases, partnerships, and market reception for ${subject}`,
        ]
      : [
          `汇总近期 ${subject} 的关键发布事件、行业动向与媒体观点`,
          `追踪 ${subject} 的重要版本更新、合作动态与市场反响`,
        ];
  } else if (/舆情|口碑|危机|热点|声量|吐槽|评价|品牌|mentions|sentiment|social|chatgpt|claude|openai|tesla|apple/i.test(raw)) {
    template = 'social';
    templateLabel = isEn ? 'Social Sentiment Insights' : '社媒舆情洞察';
    reason = isEn
      ? 'Detected brand/buzz discussion intent — prioritize cross-platform volume, sentiment split, and verbatim voices.'
      : '识别到品牌/热点讨论主题，推荐重点观察跨平台声量趋势、正负口碑与代表原声';
    focusSuggestions = isEn
      ? [
          `Analyze positive/negative sentiment, key controversies, and feature feedback on ${subject} across Reddit & X`,
          `Track recent buzz shifts, competitor comparisons, and user switching triggers for ${subject}`,
        ]
      : [
          `分析 ${subject} 在 Reddit 与 X 上的正负口碑结构、核心争议与热门功能反馈`,
          `追踪 ${subject} 近期讨论声量变化、竞品对比及用户迁移原因`,
        ];
  }

  const termSet = new Set<string>();
  const poly = queryMeanings(topic.trim());
  if (poly) {
    for (const m of poly.meanings) {
      for (const term of m.includeTerms.slice(0, 3)) termSet.add(term);
    }
  }
  for (const rule of BILINGUAL_EXPANSIONS) {
    if (rule.match.test(raw)) {
      for (const term of rule.terms) termSet.add(term);
    }
  }
  if (termSet.size === 0 && topic.trim().length >= 2) {
    termSet.add(`${topic.trim()} review`);
    termSet.add(`${topic.trim()} alternative`);
    termSet.add(`${topic.trim()} 评测`);
    termSet.add(`${topic.trim()} 痛点`);
  }
  termSet.delete(topic.trim());

  return {
    template,
    templateLabel,
    reason,
    focusSuggestions,
    suggestedTerms: [...termSet].slice(0, 8),
  };
}

export function ReportIntentAssistant({
  topic,
  focus,
  template,
  retrievalPlan,
  onSelectTemplate,
  onSelectFocus,
  onUpdatePlan,
}: {
  topic: string;
  focus: string;
  template: ReportTemplateType;
  retrievalPlan?: ResearchRetrievalPlan;
  onSelectTemplate: (next: ReportTemplateType) => void;
  onSelectFocus: (next: string) => void;
  onUpdatePlan: (next?: ResearchRetrievalPlan) => void;
}) {
  const { lang, t } = useI18n();
  const [customTerm, setCustomTerm] = useState('');
  const intent = useMemo(() => analyzeReportIntent(topic, focus, lang === 'en'), [topic, focus, lang]);
  if (!intent) return null;

  const activeTerms = retrievalPlan?.related ?? [];
  const toggleTerm = (term: string) => {
    const exists = activeTerms.includes(term);
    const nextRelated = exists
      ? activeTerms.filter((item) => item !== term)
      : [...activeTerms, term].slice(0, 8);
    if (!nextRelated.length && !(retrievalPlan?.aliases.length) && !(retrievalPlan?.exclusions.length) && !retrievalPlan?.archiveQuery) {
      onUpdatePlan(undefined);
      return;
    }
    onUpdatePlan({
      aliases: retrievalPlan?.aliases ?? [],
      related: nextRelated,
      exclusions: retrievalPlan?.exclusions ?? [],
      ...(retrievalPlan?.archiveQuery ? { archiveQuery: retrievalPlan.archiveQuery } : {}),
    });
  };

  const addCustom = () => {
    const clean = customTerm.trim().slice(0, 80);
    if (!clean || activeTerms.includes(clean)) {
      setCustomTerm('');
      return;
    }
    toggleTerm(clean);
    setCustomTerm('');
  };

  return (
    <div className="rounded-lg border border-border/80 bg-muted/30 p-3.5 text-xs space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <Sparkles size={14} className="text-primary" aria-hidden="true" />
          <span>{t('Smart intent recognition & keyword expansion', '智能意图识别与拓展词推荐')}</span>
        </div>
        {template !== intent.template ? (
          <button
            type="button"
            className="ds-btn ds-btn--ghost"
            style={{ height: 26, fontSize: 11.5, padding: '0 10px' }}
            onClick={() => onSelectTemplate(intent.template)}
          >
            <Wand2 size={12} />
            <span>{t(`Switch to ${intent.templateLabel}`, `采纳推荐：${intent.templateLabel}`)}</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
            <Check size={12} />
            {t(`Matched: ${intent.templateLabel}`, `已匹配推荐类型：${intent.templateLabel}`)}
          </span>
        )}
      </div>

      <p className="m-0 text-muted-foreground">{intent.reason}</p>

      {!focus.trim() && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">{t('Suggested focus:', '一键填入侧重点：')}</span>
          {intent.focusSuggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onSelectFocus(s)}
              className="rounded-md border border-border bg-background px-2 py-1 text-left text-[11px] text-foreground hover:border-primary hover:text-primary"
            >
              + {s}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-foreground">
            {t('Optional expanded keywords (click to include in search):', '可选拓展关键词（点击勾选纳入检索，最多 8 个）：')}
          </span>
          {activeTerms.length > 0 && (
            <span className="text-[11px] text-primary tabular-nums">
              {t(`${activeTerms.length} selected`, `已选 ${activeTerms.length} 个`)}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {[...new Set([...intent.suggestedTerms, ...activeTerms])].map((term) => {
            const on = activeTerms.includes(term);
            return (
              <button
                key={term}
                type="button"
                aria-pressed={on}
                onClick={() => toggleTerm(term)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11.5px] transition-colors ${
                  on
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground hover:border-primary/60'
                }`}
              >
                {on ? <X size={10} /> : <Plus size={10} />}
                <span>{term}</span>
              </button>
            );
          })}
          <span className="inline-flex items-center gap-1">
            <input
              type="text"
              value={customTerm}
              maxLength={80}
              onChange={(e) => setCustomTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustom();
                }
              }}
              placeholder={t('Add term…', '自定义补充词…')}
              className="wb-input"
              style={{ height: 24, width: 110, fontSize: 11, padding: '0 6px' }}
            />
            {customTerm.trim() && (
              <button type="button" className="ds-btn ds-btn--ghost" style={{ height: 24, fontSize: 11, padding: '0 6px' }} onClick={addCustom}>
                {t('Add', '添加')}
              </button>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
