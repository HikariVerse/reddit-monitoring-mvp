import { useMemo, useState } from 'react';
import type { ExplorePanelId, ExplorePanelResult, ExplorePlatformStudy } from '../../../packages/contracts/src/explore';
import { ExplorePanelCard } from '@/components/explore/ExplorePanelCard';
import { ExploreEvidenceModal } from '@/components/explore/ExploreEvidenceModal';
import { EXPLORE_PANEL_META } from '@/components/explore/explorePanelMeta';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import type { LabSnapshotEntry } from '../adapters/mockFetch';

const WIDTH_PRESETS = [
  { id: '100%', label: '100% 满宽', cls: 'w-full' },
  { id: '960', label: '960px 标准', cls: 'w-[960px] max-w-full' },
  { id: '620', label: '620px 半宽', cls: 'w-[620px] max-w-full' },
  { id: '420', label: '420px 窄卡', cls: 'w-[420px] max-w-full' },
] as const;

/** 面板可用性状态的中文业务文案；原始状态码保留在括号内作为技术详情。 */
const PANEL_STATE_LABELS: Record<string, string> = {
  ready: '可分析',
  exploratory: '探索性',
  insufficient_data: '样本不足',
  unsupported_source: '来源不支持',
  missing_fields: '字段缺失',
  unavailable_dependency: '依赖不可用',
  partial: '部分可用',
  failed: '失败',
};

export function ChartLabView({ dataset }: { dataset: LabSnapshotEntry }) {
  const platformStudies: ExplorePlatformStudy[] = useMemo(
    () => (Array.isArray(dataset.response.platformStudies) ? dataset.response.platformStudies : []),
    [dataset.response],
  );
  const [selectedPlatformIdx, setSelectedPlatformIdx] = useState(0);
  const [selectedPanelId, setSelectedPanelId] = useState<'ALL' | ExplorePanelId>('ALL');
  const [widthPreset, setWidthPreset] = useState<string>('100%');
  const [evidenceState, setEvidenceState] = useState<{ studyId: string; evidenceId: string; title: string } | null>(null);

  const activeStudy = useMemo(() => {
    const validStudies = platformStudies.filter((ps) => Boolean(ps.study));
    if (validStudies.length > 0) {
      const idx = Math.min(selectedPlatformIdx, validStudies.length - 1);
      return validStudies[idx].study!;
    }
    return dataset.response;
  }, [dataset.response, platformStudies, selectedPlatformIdx]);

  const panels: ExplorePanelResult[] = useMemo(() => {
    const base = activeStudy?.panels ?? [];
    if (selectedPanelId === 'ALL') return base;
    return base.filter((p) => p.panel_id === selectedPanelId);
  }, [activeStudy, selectedPanelId]);

  const widthClass = WIDTH_PRESETS.find((w) => w.id === widthPreset)?.cls ?? 'w-full';

  return (
    <div className="mx-auto grid w-full max-w-[1320px] gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-foreground">面板筛选：</span>
          <Select
            controlSize="sm"
            value={selectedPanelId}
            onChange={(e) => setSelectedPanelId(e.target.value as 'ALL' | ExplorePanelId)}
          >
            <option value="ALL">全部可用面板 ({activeStudy?.panels?.length ?? 0})</option>
            {(Object.keys(EXPLORE_PANEL_META) as ExplorePanelId[]).map((pid) => (
              <option key={pid} value={pid}>
                {pid} · {EXPLORE_PANEL_META[pid].titleZh}
              </option>
            ))}
          </Select>

          {platformStudies.length > 0 && (
            <>
              <span className="ml-2 font-semibold text-foreground">平台数据源：</span>
              {platformStudies.filter((ps) => Boolean(ps.study)).map((ps, idx) => {
                const pLabel = ps.platform === 'web' ? '资讯信息流' : ps.platform === 'reddit' ? 'Reddit' : 'X';
                return (
                <Button
                  key={ps.platform}
                  type="button"
                  size="xs"
                  variant={selectedPlatformIdx === idx ? 'default' : 'outline'}
                  onClick={() => setSelectedPlatformIdx(idx)}
                >
                  {pLabel} ({ps.study!.sourceProfile.analyzedDocuments})
                </Button>
                );
              })}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">容器宽度：</span>
          {WIDTH_PRESETS.map((w) => (
            <Button
              key={w.id}
              type="button"
              size="xs"
              variant={widthPreset === w.id ? 'default' : 'outline'}
              onClick={() => setWidthPreset(w.id)}
            >
              {w.label}
            </Button>
          ))}
        </div>
      </div>

      {panels.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          当前数据快照中暂无该面板数据（可切换其他面板或切换「Reddit 大规模样本」查看完整 P01–P14）。
        </div>
      ) : (
        <div className="grid gap-4">
          {panels.map((panel) => {
            const meta = EXPLORE_PANEL_META[panel.panel_id];
            return (
              <div key={`${activeStudy.studyId}:${panel.panel_id}:${widthPreset}`} className="grid gap-1.5">
                <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
                  <span>
                    <strong className="font-mono text-foreground">{panel.panel_id}</strong> · {meta?.titleZh ?? panel.title} · 状态：
                    <code className="rounded bg-muted px-1 py-0.5">
                      {PANEL_STATE_LABELS[panel.metrics[0]?.state ?? 'ready'] ?? panel.metrics[0]?.state ?? 'ready'}
                    </code>
                    <span className="ml-1 text-[11px] opacity-70">({panel.metrics[0]?.state ?? 'ready'})</span>
                  </span>
                  <span>支持直接切换子图标签与点击下钻</span>
                </div>
                <div className={widthClass}>
                  <ExplorePanelCard
                    panel={panel}
                    topic={panel.topic}
                    query={activeStudy.query}
                    sourceProfile={activeStudy.sourceProfile}
                    generatedAt={activeStudy.generatedAt}
                    studyId={activeStudy.studyId}
                    onOpenEvidence={(evidenceId, title) =>
                      setEvidenceState({ studyId: activeStudy.studyId, evidenceId, title })
                    }
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {evidenceState && (
        <ExploreEvidenceModal
          studyId={evidenceState.studyId}
          evidenceId={evidenceState.evidenceId}
          title={evidenceState.title}
          panels={activeStudy.panels}
          sampleCount={activeStudy.sourceProfile.analyzedDocuments}
          onClose={() => setEvidenceState(null)}
        />
      )}
    </div>
  );
}
