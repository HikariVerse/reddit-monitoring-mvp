import { ArrowUpRight, Crown } from 'lucide-react';
import '../styles/pricing.css';

interface UpgradeNudgeBannerProps {
  title: string;
  description: string;
  ctaLabel?: string;
  onNavigate?: (path: string) => void;
}

export function UpgradeNudgeBanner({
  title,
  description,
  ctaLabel = '查看 Pro 升级方案',
  onNavigate,
}: UpgradeNudgeBannerProps) {
  const goPricing = () => {
    if (onNavigate) onNavigate('/pricing');
    else window.location.assign('/pricing');
  };

  return (
    <div className="upgrade-nudge-banner" role="region" aria-label={title}>
      <div className="upgrade-nudge-copy">
        <Crown size={16} />
        <div>
          <strong>{title}</strong>
          <span>{description}</span>
        </div>
      </div>
      <div className="upgrade-nudge-actions">
        <button type="button" className="ds-btn ds-btn--brand" style={{ height: 32, fontSize: 12 }} onClick={goPricing}>
          <span>{ctaLabel}</span>
          <ArrowUpRight size={13} />
        </button>
      </div>
    </div>
  );
}
