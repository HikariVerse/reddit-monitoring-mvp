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
    titleEn: 'Category Demand & Seasonality',
    titleZh: '蓝海选品与声量趋势',
    descEn: 'Track category demand spikes, seasonal windows, and platform share',
    descZh: '验证品类讨论声量走势、旺季波动与跨平台热度分布',
    sampleQuery: 'portable power station',
    samplePurposeEn: 'Validate category demand trend, peak seasons, and cross-platform volume',
    samplePurposeZh: '验证品类需求趋势、季节性高峰与跨平台讨论占比',
    icon: TrendingUp,
  },
  {
    id: 'audience',
    titleEn: 'Buyer Communities & Listing Keywords',
    titleZh: '受众社区与 Listing 核心卖点词',
    descEn: 'Discover target buyer groups and high-frequency feature language',
    descZh: '定位海外高意向社区人群，提炼真实买家的自然表达与卖点词',
    sampleQuery: 'mechanical keyboard',
    samplePurposeEn: 'Identify buyer communities and extract high-intent listing keywords',
    samplePurposeZh: '定位核心买家社区并提炼可用于 Listing 标题与五点的卖点词',
    icon: Users,
  },
  {
    id: 'topics',
    titleEn: 'Negative Reviews & Return Drivers',
    titleZh: '差评痛点与退货归因',
    descEn: 'Cluster complaints, defects, and real return triggers with evidence',
    descZh: '归类高频产品缺陷、使用落差与退货诱因，直接定位原声证据',
    sampleQuery: 'robot vacuum',
    samplePurposeEn: 'Cluster recurring complaints, quality defects, and return triggers',
    samplePurposeZh: '归类高频产品吐槽、故障缺陷与导致退货的核心诱因',
    icon: Network,
  },
  {
    id: 'voice',
    titleEn: 'Price Anchors & Competitor Benchmarks',
    titleZh: '价格带卡位与竞品口碑对标',
    descEn: 'Compare willingness-to-pay cohorts, purchase intent, and brand sentiment',
    descZh: '核对消费者心理价格带、购买顾虑与主流竞品属性口碑对比',
    sampleQuery: 'open-ear headphones',
    samplePurposeEn: 'Compare consumer price anchors, buying friction, and competitor brand sentiment',
    samplePurposeZh: '对比消费者价格锚点、购买顾虑与主流竞品属性口碑表现',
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
              <span>{t('Cross-border research templates', '跨境电商常用研究方向')}</span>
            </h2>
            <p className="explore-card-desc">
              {hasTopic?t('Keep your topic and replace the research goal.', '保留已输入的主题，选择方向后替换研究目标。'):t(
                'Pick an angle to fill a sample topic and goal, or type your own topic above.',
                '选择一个研究方向，快速填入研究主题与目标。',
              )}
            </p>
          </div>
          <Badge variant="outline" className="rounded-full px-3 py-1 text-xs font-medium text-muted-foreground">
            {t('4 E-Commerce Playbooks', '4 类电商实战场景')}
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
