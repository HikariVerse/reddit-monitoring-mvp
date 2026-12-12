import type { ExploreAnalyzeResponse } from '../../../../../packages/contracts/src/explore';
import { EXPLORE_PLATFORMS } from '../explore/exploreSources';
import { Button } from '../ui/button';

export function ReportStudyScope({ snapshot, onOpen }: {
  snapshot: ExploreAnalyzeResponse;
  onOpen: () => void;
}) {
  const sources = snapshot.platformStudies?.length
    ? snapshot.platformStudies.map(({ platform, study }) => ({
        label: EXPLORE_PLATFORMS[platform][1], profile: study?.sourceProfile,
      }))
    : [{ label: snapshot.sourceProfile.sourceLabel, profile: snapshot.sourceProfile }];
  return (
    <section aria-label="复用的研究快照" className="rw-snapshot">
      <header>
        <div>
          <span className="text-xs text-text-secondary">复用已有研究 · 按原样本生成</span>
          <h2>{snapshot.query || '所选范围的全部主题'}</h2>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onOpen}>查看原分析</Button>
      </header>
      <ul>
        {sources.map(({ label, profile }) => {
          const count = profile?.analyzedDocuments;
          const from = profile?.timeRange.from?.slice(0, 10);
          const to = profile?.timeRange.to?.slice(0, 10);
          const dates = from && to && from !== to ? `${from} 至 ${to}` : from ?? to;
          return <li key={label}>
            <strong>{label} · {count == null ? '未完成分析' : count ? `${count.toLocaleString()} 条有效样本` : '无有效样本'}</strong>
            <span>{count ? dates ? `${dates} UTC` : '原文日期不详' : '仅列入范围说明'}</span>
          </li>;
        })}
      </ul>
      <p>本次报告沿用快照中的平台、日期和原文。要更换样本，请回到原分析修改条件后重新探索。</p>
    </section>
  );
}
