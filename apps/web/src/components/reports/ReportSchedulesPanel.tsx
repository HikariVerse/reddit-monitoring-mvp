import { useState } from 'react';
import { CalendarClock, Pause, Play, Plus, Trash2, Zap } from 'lucide-react';
import {
  useCreateReportScheduleMutation,
  useDeleteReportScheduleMutation,
  useReportSchedulesQuery,
  useTriggerReportScheduleMutation,
  useUpdateReportScheduleMutation,
  type ReportTemplateType,
} from '../../api/reports';
import { formatApiError } from '../../api/hooks';
import { useI18n } from '../../i18n/translations';
import { EXPLORE_PLATFORMS, type ExploreResearchPlatform } from '../explore/exploreSources';

type PlanKind = 'report' | 'analysis' | 'collection';

export function ReportSchedulesPanel({
  projectId,
  projectName,
  projectTopic,
  projectPlatforms,
  hideCollectionKind = false,
  onNavigate,
}: {
  projectId?: string;
  projectName?: string;
  projectTopic?: string;
  projectPlatforms?: readonly ExploreResearchPlatform[];
  hideCollectionKind?: boolean;
  onNavigate: (path: string) => void;
}) {
  const { t } = useI18n();
  const planLabels: Record<PlanKind, string> = {
    report: t('Scheduled Report', '周期报告'),
    analysis: t('Scheduled Analysis', '定期分析'),
    collection: t('Continuous Collection', '持续采集'),
  };
  const schedQuery = useReportSchedulesQuery(projectId, true);
  const createMut = useCreateReportScheduleMutation();
  const updateMut = useUpdateReportScheduleMutation();
  const deleteMut = useDeleteReportScheduleMutation();
  const triggerMut = useTriggerReportScheduleMutation();

  const [openForm, setOpenForm] = useState(false);
  const [name, setName] = useState(projectName ? `${projectName} · ${t('Periodic Report', '定期研究报告')}` : t('Daily Industry Briefing', '每日行业情报简报'));
  const [template, setTemplate] = useState<ReportTemplateType>(projectId ? 'social' : 'industry');
  const [cadence, setCadence] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [windowHours, setWindowHours] = useState(24);
  const [kind, setKind] = useState<PlanKind>('report');
  const [windowMode, setWindowMode] = useState<'period' | 'rolling' | 'cumulative'>('rolling');
  const [timezone, setTimeZone] = useState('Asia/Shanghai');
  const [topic, setTopic] = useState('');
  const [platform, setPlatform] = useState<'x' | 'reddit'>('x');
  const [researchPlatforms, setResearchPlatforms] = useState<ExploreResearchPlatform[]>(
    () => projectPlatforms?.length ? [...projectPlatforms] : ['web', 'reddit', 'x'],
  );
  const [collectionLimit, setCollectionLimit] = useState(20);
  const [confirmCollection, setConfirmCollection] = useState(false);
  const [waitForCollectionMaxSeconds, setWaitForCollectionMaxSeconds] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const schedules = schedQuery.data?.schedules ?? [];
  const platformScope = kind === 'analysis' || (kind === 'report' && template !== 'industry' && Boolean(projectPlatforms?.length));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    try {
      if (kind === 'collection' && !confirmCollection) {
        setErr('请确认周期采集的范围及额度。');
        return;
      }
      if (platformScope && !researchPlatforms.length) {
        setErr('请至少选择一个研究平台。');
        return;
      }
      await createMut.mutateAsync({
        name: name.trim() || planLabels[kind],
        template,
        projectId: projectId ?? null,
        cadence,
        windowHours,
        timezone: timezone.trim(),
        enabled: true,
        config: {
          kind,
          topic: topic.trim() || projectTopic || projectName || name.trim(),
          windowMode,
          primarySource: platformScope ? 'platforms' : template === 'industry' && kind === 'report' ? 'stories' : projectId ? 'project' : 'stories',
          ...(platformScope ? { platforms: researchPlatforms } : {}),
          ...(kind !== 'collection' && projectId && waitForCollectionMaxSeconds > 0
            ? { waitForCollectionMaxSeconds }
            : {}),
          ...(kind === 'collection' ? {
            platforms: [platform],
            collectionAction: { enabled: true, confirmed: confirmCollection, platform, targetType: 'keyword',
              targetValue: topic.trim(), limit: collectionLimit, lookbackDays: Math.min(365, Math.max(1, Math.ceil(windowHours / 24))) },
          } : {}),
        },
      });
      setOpenForm(false);
      setNotice(`${planLabels[kind]}计划已启用。`);
    } catch (e2) {
      setErr(formatApiError(e2));
    }
  };

  return (
    <section className="ds-card" style={{ padding: 16, display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 14 }}>
            <CalendarClock size={15} color="var(--wb-purple-deep)" />
            <span>周期研究计划</span>
          </div>
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: '3px 0 0' }}>
            {projectId ? '可分别开启持续采集、定期分析和周期报告。采集按账号当前额度执行。' : '按选定的时间窗口定期从已入库资料生成独立报告。'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="ds-btn ds-btn--ghost"
            onClick={() => onNavigate(projectId ? `/settings?tab=automation&filterProjectId=${encodeURIComponent(projectId)}` : '/settings?tab=automation')}
          >
            <span>配置日报/周报邮箱推送</span>
          </button>
          <button type="button" className="ds-btn ds-btn--ghost" onClick={() => setOpenForm((v) => !v)}>
            <Plus size={13} />
            <span>{projectId ? '新建周期计划' : '新建定期报告'}</span>
          </button>
        </div>
      </div>

      {err && <div className="wb-alert wb-alert--error">{err}</div>}
      {notice && <div className="wb-alert wb-alert--success">{notice}</div>}

      {openForm && (
        <form onSubmit={(e) => void handleCreate(e)} style={{ padding: 12, background: '#f8fafc', borderRadius: 8, border: '1px solid var(--line)', display: 'grid', gap: 10 }}>
          <div className="wb-grid-2">
            {projectId && <div className="wb-field">
              <label htmlFor="research-schedule-kind">计划类型</label>
              <select id="research-schedule-kind" className="wb-select" value={kind} onChange={(e) => {
                const next = e.target.value as PlanKind;
                setKind(next);
                setName(`${projectName || ''} ${planLabels[next]}`.trim());
                setConfirmCollection(false);
              }}>
                {Object.entries(planLabels)
                  .filter(([value]) => !hideCollectionKind || value !== 'collection')
                  .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>}
            {kind === 'report' && <div className="wb-field">
              <label>计划名称</label>
              <input className="wb-input" required value={name} onChange={(e) => setName(e.target.value)} />
            </div>}
            {projectId && <div className="wb-field">
              <label htmlFor="research-schedule-topic">{kind === 'collection' ? '采集查询词' : '研究关键词'}</label>
              <input id="research-schedule-topic" className="wb-input"
                placeholder={kind !== 'collection' ? projectTopic : undefined}
                required={kind === 'collection' || (kind === 'analysis' && !projectTopic)} value={topic}
                onChange={(e) => { setTopic(e.target.value); setConfirmCollection(false); }} />
            </div>}
            {kind === 'report' && <label className="wb-field">
              <span>报告模板</span>
              <select className="wb-select" value={template} onChange={(e) => setTemplate(e.target.value as ReportTemplateType)}>
                <option value="industry">行业情报简报</option>
                <option value="social">社媒舆情洞察</option>
                <option value="commerce">电商市场研究</option>
                <option value="custom">自定义研究报告</option>
              </select>
            </label>}
          </div>
          <div className="wb-grid-2">
            <div className="wb-field">
              <label>自动产出频率</label>
              <select
                className="wb-select"
                value={cadence}
                onChange={(e) => {
                  const next = e.target.value as 'daily' | 'weekly' | 'monthly';
                  setCadence(next);
                  setWindowHours(next === 'weekly' ? 168 : next === 'monthly' ? 720 : 24);
                  setConfirmCollection(false);
                }}
              >
                <option value="daily">每日 08:00（所选时区）</option>
                <option value="weekly">每周</option>
                <option value="monthly">每月</option>
              </select>
            </div>
            {(windowMode === 'rolling' || kind === 'collection') && <div className="wb-field">
              <label>回溯数据窗口（小时）</label>
              <input type="number" className="wb-input" min={1} max={8760} value={windowHours}
                onChange={(e) => { setWindowHours(Number(e.target.value) || 24); setConfirmCollection(false); }} />
            </div>}
            <div className="wb-field">
              <label htmlFor="research-window-mode">窗口方式</label>
              <select id="research-window-mode" className="wb-select" value={windowMode} onChange={(e) => {
                setWindowMode(e.target.value as typeof windowMode); setConfirmCollection(false);
              }}>
                <option value="period">按执行周期</option><option value="rolling">滚动回溯</option><option value="cumulative">从计划创建起累计</option>
              </select>
            </div>
            <div className="wb-field">
              <label htmlFor="research-schedule-timezone">{t('Timezone', '时区')}</label>
              <input id="research-schedule-timezone" className="wb-input" required value={timezone}
                onChange={(e) => { setTimeZone(e.target.value); setConfirmCollection(false); }} />
            </div>
            {kind !== 'collection' && projectId && (
              <div className="wb-field">
                <label htmlFor="research-schedule-wait">{t('Max wait for in-flight collection (sec)', '等待在途采集上限（秒）')}</label>
                <input
                  id="research-schedule-wait"
                  type="number"
                  className="wb-input"
                  min={0}
                  max={600}
                  value={waitForCollectionMaxSeconds}
                  onChange={(e) => setWaitForCollectionMaxSeconds(Math.max(0, Math.min(600, Number(e.target.value) || 0)))}
                />
              </div>
            )}
          </div>
          {platformScope && <fieldset className="wb-field">
            <legend>周期研究平台</legend>
            <div className="flex flex-wrap gap-3">
              {(Object.keys(EXPLORE_PLATFORMS) as ExploreResearchPlatform[]).map((item) => (
                <label key={item} className="flex items-center gap-2">
                  <input type="checkbox" checked={researchPlatforms.includes(item)}
                    onChange={() => setResearchPlatforms((current) => current.includes(item)
                      ? current.filter((selected) => selected !== item) : [...current, item])} />
                  {EXPLORE_PLATFORMS[item][1]}
                </label>
              ))}
            </div>
          </fieldset>}
          {kind === 'collection' && <div className="wb-grid-2">
            <label className="wb-field">采集平台
              <select className="wb-select" value={platform} onChange={(e) => { setPlatform(e.target.value as 'x' | 'reddit'); setConfirmCollection(false); }}>
                <option value="x">X</option><option value="reddit">Reddit</option>
              </select>
            </label>
            <label className="wb-field">每周期获取上限
              <input type="number" className="wb-input" required min={10} max={5000} value={collectionLimit}
                onChange={(e) => { setCollectionLimit(Number(e.target.value)); setConfirmCollection(false); }} />
            </label>
            <label><input type="checkbox" checked={confirmCollection} onChange={(e) => setConfirmCollection(e.target.checked)} /> 按上述范围和上限使用账号采集额度</label>
          </div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="ds-btn" disabled={createMut.isPending}>保存并启用</button>
            <button type="button" className="ds-btn ds-btn--ghost" onClick={() => setOpenForm(false)}>取消</button>
          </div>
        </form>
      )}

      {schedules.length === 0 ? (
        <div style={{ fontSize: 12.5, color: 'var(--muted)', padding: '10px 0' }}>
          暂未配置周期计划。
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {schedules.map((s) => (
            <div key={s.id} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <b style={{ fontSize: 13 }}>{s.name}</b>
                  <span className="tag">{planLabels[s.config.kind === 'analysis' || s.config.kind === 'collection' ? s.config.kind : 'report']}</span>
                  <span className={`tag ${s.enabled ? 'tag--mint' : ''}`} style={{ fontSize: 10.5 }}>
                    {s.enabled ? '运行中' : '已暂停'}
                  </span>
                  <span className="tag" style={{ fontSize: 10.5 }}>
                    {s.cadence === 'daily' ? '每日' : s.cadence === 'weekly' ? '每周' : s.cadence === 'monthly' ? '每月' : `每 ${s.intervalMinutes} 分钟`} · {s.windowHours}h 窗口
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>
                  下次运行：{s.nextRunAt.slice(0, 16).replace('T', ' ')} UTC
                  {s.lastRunAt ? ` · 最近运行：${s.lastRunAt.slice(0, 16).replace('T', ' ')} UTC (${s.lastStatus ?? 'ok'})` : ' · 尚未执行'}
                  {s.lastError ? ` · 异常：${s.lastError}` : ''}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost"
                  style={{ fontSize: 11.5 }}
                  disabled={triggerMut.isPending || s.lastStatus === 'project_removed'}
                  onClick={async () => {
                    setErr(null);
                    try {
                      const res = await triggerMut.mutateAsync(s.id);
                      if (res.runId) onNavigate(`/reports/runs/${encodeURIComponent(res.runId)}`);
                    } catch (e) {
                      setErr(formatApiError(e));
                    }
                  }}
                >
                  <Zap size={12} />
                  <span>立即执行一次</span>
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn--ghost"
                  style={{ fontSize: 11.5 }}
                  disabled={updateMut.isPending || s.lastStatus === 'project_removed'}
                  onClick={async () => {
                    setErr(null);
                    try {
                      await updateMut.mutateAsync({ id: s.id, body: { enabled: !s.enabled } });
                    } catch (e) {
                      setErr(formatApiError(e));
                    }
                  }}
                >
                  {s.enabled ? <Pause size={12} /> : <Play size={12} />}
                  <span>{s.enabled ? '暂停' : '恢复'}</span>
                </button>
                <button
                  type="button"
                  className="ds-btn ds-btn--quiet"
                  aria-label={`删除周期计划 ${s.name}`}
                  disabled={deleteMut.isPending}
                  onClick={async () => {
                    if (!window.confirm(`确定删除周期计划“${s.name}”？`)) return;
                    setErr(null);
                    try {
                      await deleteMut.mutateAsync(s.id);
                    } catch (e) {
                      setErr(formatApiError(e));
                    }
                  }}
                >
                  <Trash2 size={12} color="#a8462f" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
