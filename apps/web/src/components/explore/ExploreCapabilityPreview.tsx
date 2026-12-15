import { Network, Sparkles, Target, TrendingUp, Users } from 'lucide-react';
import type { ExploreScenarioId } from '../../../../../packages/contracts/src/explore';
import { useI18n } from '@/i18n/translations';
import { Badge } from '../ui/badge';
import { Card, CardContent } from '../ui/card';

function PreviewMiniGraphic({ id }: { id: ExploreScenarioId }) {
  if (id === 'pulse') {
    return (
      <svg className="explore-preview-graphic" width="76" height="36" viewBox="0 0 76 36" fill="none" aria-hidden="true">
        <path d="M4 30 L18 22 L30 25 L44 13 L56 17 L72 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M4 30 L18 22 L30 25 L44 13 L56 17 L72 6 L72 34 L4 34 Z" fill="currentColor" fillOpacity="0.1" />
      </svg>
    );
  }
  if (id === 'audience') {
    return (
      <svg className="explore-preview-graphic" width="76" height="36" viewBox="0 0 76 36" fill="none" aria-hidden="true">
        <rect x="4" y="4" width="66" height="6.5" rx="3.25" fill="currentColor" fillOpacity="0.82" />
        <rect x="4" y="15" width="46" height="6.5" rx="3.25" fill="currentColor" fillOpacity="0.55" />
        <rect x="4" y="26" width="28" height="6.5" rx="3.25" fill="currentColor" fillOpacity="0.28" />
      </svg>
    );
  }
  if (id === 'topics') {
    return (
      <svg className="explore-preview-graphic" width="76" height="40" viewBox="0 0 76 40" fill="none" aria-hidden="true">
        <line x1="14" y1="22" x2="32" y2="10" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.5" />
        <line x1="32" y1="10" x2="52" y2="18" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.5" />
        <line x1="14" y1="22" x2="36" y2="31" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.5" />
        <line x1="36" y1="31" x2="52" y2="18" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.5" />
        <line x1="52" y1="18" x2="66" y2="30" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.5" />
        <circle cx="14" cy="22" r="5" fill="currentColor" fillOpacity="0.85" />
        <circle cx="32" cy="10" r="4" fill="currentColor" fillOpacity="0.6" />
        <circle cx="52" cy="18" r="6" fill="currentColor" fillOpacity="0.95" />
        <circle cx="36" cy="31" r="3.5" fill="currentColor" fillOpacity="0.45" />
        <circle cx="66" cy="30" r="4" fill="currentColor" fillOpacity="0.35" />
      </svg>
    );
  }
  return (
    <svg className="explore-preview-graphic" width="76" height="36" viewBox="0 0 76 36" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="52" height="6.5" rx="3.25" fill="currentColor" fillOpacity="0.55" />
      <rect x="4" y="15" width="38" height="6.5" rx="3.25" fill="currentColor" fillOpacity="0.35" />
      <rect x="4" y="26" width="58" height="6.5" rx="3.25" fill="currentColor" fillOpacity="0.82" />
      <circle cx="69" cy="7.2" r="2.5" fill="currentColor" fillOpacity="0.35" />
      <circle cx="69" cy="18.2" r="2.5" fill="currentColor" fillOpacity="0.55" />
      <circle cx="69" cy="29.2" r="2.5" fill="currentColor" fillOpacity="0.82" />
    </svg>
  );
}

const PREVIEW_TILES: readonly {
  id: ExploreScenarioId;
  titleEn: string;
  titleZh: string;
  descEn: string;
  descZh: string;
  sampleQuery: string;
  samplePurposeEn: string;
  samplePurposeZh: string;
  icon: typeof TrendingUp;
}[] = [
  {
    id: 'pulse',
    titleEn: 'Market Trend & Volume',
    titleZh: '市场热度与趋势变化',
    descEn: 'Track discussion spikes, active days, and source distribution',
    descZh: '查看讨论声量走势、异常波动与平台分布',
    sampleQuery: 'ChatGPT',
    samplePurposeEn: 'Track discussion trend and platform share',
    samplePurposeZh: '追踪近期讨论声量趋势与跨平台分布',
    icon: TrendingUp,
  },
  {
    id: 'audience',
    titleEn: 'Audience & Hot Words',
    titleZh: '受众社区与高频表达',
    descEn: 'See which communities talk most and what terms stand out',
    descZh: '了解核心讨论社区、人群分布与高频关键词',
    sampleQuery: 'mechanical keyboard',
    samplePurposeEn: 'Compare community preferences and common terms',
    samplePurposeZh: '对比不同社区受众分布与高频讨论词汇',
    icon: Users,
  },
  {
    id: 'topics',
    titleEn: 'Topics & Viewpoints',
    titleZh: '核心话题与代表观点',
    descEn: 'Group discussions into clear themes with representative posts',
    descZh: '自动归纳核心讨论主题并定位代表性原帖',
    sampleQuery: 'robot vacuum',
    samplePurposeEn: 'Summarize main discussion themes and opinions',
    samplePurposeZh: '归纳主要讨论话题与用户关注焦点',
    icon: Network,
  },
  {
    id: 'voice',
    titleEn: 'Pain Points & Buying Decisions',
    titleZh: '用户痛点、口碑与价格关注',
    descEn: 'Discover complaints, unmet needs, and price sensitivity',
    descZh: '发现产品吐槽痛点、使用场景、价格带与竞品对比',
    sampleQuery: 'open-ear headphones',
    samplePurposeEn: 'Compare consumer pain points, pricing, and brand sentiment',
    samplePurposeZh: '对比消费者痛点、价格敏感度与品牌口碑',
    icon: Target,
  },
];

export function ExploreCapabilityPreview({
  onSelectTemplate, hasTopic,
}: {
  hasTopic?:boolean;
  onSelectTemplate?: (query: string, purpose: string) => void;
}) {
  const { t } = useI18n();
  return (
    <Card className="explore-surface-card gap-0 py-0 shadow-xs">
      <CardContent className="p-0">
        <div className="explore-preview-head">
          <div>
            <h2 className="explore-preview-title">
              <Sparkles size={16} className="text-primary" />
              <span>{t('Common research angles', '常见研究方向')}</span>
            </h2>
            <p className="explore-card-desc">
              {hasTopic?t('Keep your topic and replace the research goal.', '保留已输入的主题，选择方向后替换研究目标。'):t(
                'Pick an angle to fill a sample topic and goal, or type your own topic above.',
                '选择一个研究方向，快速填入研究主题与目标。',
              )}
            </p>
          </div>
          <Badge variant="outline" className="rounded-full px-3 py-1 text-xs font-medium text-muted-foreground">
            {t('4 Templates', '4 类常见场景')}
          </Badge>
        </div>

        <div className="explore-preview-grid">
          {PREVIEW_TILES.map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => onSelectTemplate?.(tile.sampleQuery, t(tile.samplePurposeEn, tile.samplePurposeZh))}
                className="explore-preview-tile w-full cursor-pointer text-left transition-colors hover:border-signal hover:bg-selected/40"
              >
                <div className="explore-preview-tile-left">
                  <div className="explore-preview-icon">
                    <Icon size={17} />
                  </div>
                  <div className="min-w-0">
                    <div className="explore-preview-tile-title">{t(tile.titleEn, tile.titleZh)}</div>
                    <p className="explore-preview-tile-desc">{t(tile.descEn, tile.descZh)}</p>
                  </div>
                </div>
                <PreviewMiniGraphic id={tile.id} />
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
