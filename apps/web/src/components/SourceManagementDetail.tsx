import type { ReactNode } from 'react';
import { AlertCircle, CalendarClock, ExternalLink, Radio, Rss } from 'lucide-react';
import type { CollectionSource } from '../contracts/api';
import { formatSourceTarget } from '../contracts/api';
import { useSourceStatus } from '../lib/sourceStatus';
import { useI18n } from '../i18n/translations';
import { FeedSourcePreview, ResearchSourceProjects } from './SourceDomainOverview';
import { Button } from './ui/button';

type Section = 'overview' | 'plan' | 'jobs' | 'technical';
type DetailProps = {
  source: CollectionSource;
  section: Section;
  readiness?: ReactNode;
  update: ReactNode;
  jobHistory: ReactNode;
  diagnostics: ReactNode;
  onRun?: () => void;
  onPreview?: () => void;
  onJobs: () => void;
};

function SourceDiagnostics({ source, section, diagnostics, jobHistory }: Pick<DetailProps, 'source' | 'section' | 'diagnostics' | 'jobHistory'>) {
  const { t } = useI18n();
  return <>
    <details className="source-detail-disclosure" open={section === 'jobs' ? true : undefined}>
      <summary>{source.deliveryMode === 'push' ? t('Delivery records', '推送记录') : t('Collection history', '任务记录')}</summary>{jobHistory}
    </details>
    <details className="source-detail-disclosure" open={section === 'technical' ? true : undefined}>
      <summary>{t('Technical details', '技术诊断')}</summary>
      <dl className="source-technical-details">
        <div><dt>{t('Provider', '采集服务')}</dt><dd>{source.primaryProvider}</dd></div>
        <div><dt>{t('Domain / Lane', '数据域 / 通道')}</dt><dd>{source.usageDomain ?? 'research'} · {source.feedLane ?? 'monitor_only'}</dd></div>
        <div><dt>{t('Revision', '版本')}</dt><dd>{source.revision}</dd></div>
        {source.sourceGroup && <div><dt>{t('Source group', '来源分类')}</dt><dd>{source.sourceGroup}</dd></div>}
        {source.lastCheckedAt && <div><dt>{t('Last check (UTC)', '上次检查（UTC）')}</dt><dd>{source.lastCheckedAt}</dd></div>}
      </dl>
      {diagnostics}
    </details>
  </>;
}

export function ResearchSourceDetail({ source, section, readiness, update, jobHistory, diagnostics, onRun, onJobs }: DetailProps) {
  const { t } = useI18n();
  const { timestamp, status } = useSourceStatus();
  // 健康状态决定整段的视觉权重：异常来源在打开详情时就应该被看见。
  const tone = source.health.lastError || (source.health.consecutiveFailures ?? 0) > 0
    ? 'failed'
    : source.health.lastStatus === 'succeeded'
      ? 'ok'
      : 'idle';
  return <div className="source-detail-stack">
    <section className={`source-detail-section source-health source-health--${tone}`}>
      <div className="source-section-heading">
        <div className="source-health-status">
          <span className="source-health-dot" aria-hidden="true" />
          <strong>{status(source)}</strong>
        </div>
        {onRun && <Button type="button" className="intake-primary" onClick={onRun}>{t('Run once', '运行一次')}</Button>}
      </div>

      {/* 关键指标横排：管理员打开详情最关心「最近成功了吗、入了多少、连续失败几次」。
          原先这四项散落成四行相似文字，需要逐行阅读才能拼出结论。 */}
      <dl className="source-health-metrics">
        <div>
          <dt>{t('Last success', '最近成功')}</dt>
          <dd>
            {source.lastSuccessAt
              ? <time dateTime={source.lastSuccessAt}>{timestamp(source.lastSuccessAt)}</time>
              : t('Never', '从未')}
          </dd>
        </div>
        <div>
          <dt>{t('Last run added', '上次新增')}</dt>
          <dd className="tabular-nums">
            {source.health.lastInsertedCount != null
              ? source.health.lastInsertedCount.toLocaleString()
              : '—'}
          </dd>
        </div>
        <div>
          <dt>{t('Last run fetched', '上次抓取')}</dt>
          <dd className="tabular-nums">
            {source.health.lastFetchedCount != null
              ? source.health.lastFetchedCount.toLocaleString()
              : '—'}
          </dd>
        </div>
        <div>
          <dt>{t('Consecutive failures', '连续失败')}</dt>
          <dd className={`tabular-nums${(source.health.consecutiveFailures ?? 0) > 0 ? ' is-alert' : ''}`}>
            {source.health.consecutiveFailures ?? 0}
          </dd>
        </div>
      </dl>

      {source.health.lastError && <details className="source-detail-disclosure" open><summary><AlertCircle size={15} />{t('Recent run failed · diagnostic details', '最近一次运行失败 · 查看诊断详情')}</summary><p>{source.health.lastError}</p></details>}
      {readiness}
      <button type="button" className="collection-text-button" onClick={onJobs}>{t('View jobs for this source', '查看此来源的任务')}</button>
    </section>
    <section className="source-detail-section">
      <h3><CalendarClock size={16} />{source.deliveryMode === 'pull' ? t('Collection plan', '自动采集与执行计划') : t('External delivery', '外部推送')}</h3>
      {update}
    </section>
    <ResearchSourceProjects sourceId={source.id} />
    <SourceDiagnostics source={source} section={section} diagnostics={diagnostics} jobHistory={jobHistory} />
  </div>;
}

export function FeedSourceDetail({ source, section, readiness, update, jobHistory, diagnostics, onPreview, onJobs }: DetailProps) {
  const { t } = useI18n();
  const { status, timestamp } = useSourceStatus();
  const pull = source.deliveryMode === 'pull';
  return <div className="source-detail-stack feed-source-detail">
    <FeedSourcePreview source={source} />
    <section className="source-detail-section">
      <div className="source-section-heading">
        <div>
          <h3>{pull ? <Rss size={16} /> : <Radio size={16} />}{pull ? t('Subscription and updates', '订阅与更新') : t('External delivery', '外部推送')}</h3>
          <p><strong>{status(source)}</strong>{source.lastCheckedAt && <> · <time dateTime={source.lastCheckedAt}>{timestamp(source.lastCheckedAt)}</time></>}</p>
          {pull && <p className="source-target-address">{formatSourceTarget(source.target)}</p>}
          {source.health.lastInsertedCount != null && <p>{t(`${source.health.lastInsertedCount} new items saved on the last run.`, `上次运行新增入库 ${source.health.lastInsertedCount} 条。`)}</p>}
        </div>
        {onPreview && <Button type="button" variant="outline" onClick={onPreview}><ExternalLink size={14} />{t('Preview fetch', '预览抓取')}</Button>}
      </div>
      {source.state === 'archived' && (
        <div role="status" className="wb-alert wb-alert--info" style={{ marginTop: 8 }}>
          {t(
            'This feed source is archived. Run "Preview fetch" to verify availability and feed quality before clicking Activate.',
            '当前资讯源处于归档（archived）状态；重新启用前建议先点击右上角「预览抓取」验证地址可用性与内容质量。',
          )}
        </div>
      )}
      {readiness}
      {update}
      <button type="button" className="collection-text-button" onClick={onJobs}>{pull ? t('View jobs for this source', '查看此来源的任务') : t('View delivery records', '查看推送记录')}</button>
    </section>
    <SourceDiagnostics source={source} section={section} diagnostics={diagnostics} jobHistory={jobHistory} />
  </div>;
}
