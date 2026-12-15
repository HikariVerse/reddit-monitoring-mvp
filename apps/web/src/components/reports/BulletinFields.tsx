import { FormatRegistry } from '@sinclair/typebox';
import type { ReportFeedSelection } from '../../../../../packages/contracts/src/reports';
import { describeBulletin, feedVersionParts, type BulletinScope } from '../../../../../packages/contracts/src/feed-scope';
import type { ResourceDiscoveryResponse } from '../../api/reports';
import { SOURCE_GROUPS } from '../../lib/sourceLabels';
import './bulletin.css';

// TypeBox's client-side draft checks also validate IDs and ISO timestamps.
// The API validates the complete request and authorizes the records again.
if (!FormatRegistry.Has('uuid')) FormatRegistry.Set('uuid', value =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));
if (!FormatRegistry.Has('date-time')) FormatRegistry.Set('date-time', value =>
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(value) && Number.isFinite(Date.parse(value)));

const today = () => new Date().toISOString().slice(0, 10);
const time = (stamp: string) => new Date(stamp).toLocaleString('zh-CN', {
  timeZone:'Asia/Shanghai', month:'2-digit', day:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:false,
});
const platforms = {web:'Web', x:'X', reddit:'Reddit', bluesky:'Bluesky'};

export function BulletinFields({scope, update, exit}: {
  scope: BulletinScope;
  update: (next: BulletinScope) => void;
  exit: () => void;
}) {
  const {storyView, storyDate, sourceGroup, feedSelection: s} = scope;
  const social = s?.channelScope === 'social';
  const cards = s?.cards;
  const hasDrill = !!(s?.term || s?.topicId || s?.bucketFrom || s?.bucketTo || s?.insightSourceGroup ||
    s?.insightSourceId || s?.insightTier || s?.insightLanguage);
  const clearDrill = (patch: Partial<ReportFeedSelection> = {}) => s && ({
    ...s, term:undefined, topicId:undefined, bucketFrom:undefined, bucketTo:undefined,
    insightSourceGroup:undefined, insightSourceId:undefined, insightTier:undefined, insightLanguage:undefined, ...patch,
  });
  const patch = (values: Partial<ReportFeedSelection>) => update({...scope,feedSelection:clearDrill(values)});
  return <section className="rw-bulletin" aria-label="简报资料范围">
    <header>
      <strong>{cards ? '本页内容 · 固定条目' : '事件范围 · 按筛选重查'}</strong>
      {s && <button type="button" className="auth-link" onClick={exit}>改为按平台研究</button>}
    </header>
    <p>{describeBulletin(scope)}</p>
    {cards ? <p>保留本页条目和顺序。预检时重新核对权限，失效条目不会用新推荐替补。</p> : <>
      <p>按所选时段和条件重新查询整个事件列表，包含尚未翻到的事件。生成前可核对数量和样本。</p>
      <div className="rw-bulletin-fields">
        <label className="wb-field">简报周期
          <select className="wb-select" value={storyView} onChange={e => update({...scope,
            storyView:e.target.value as BulletinScope['storyView'],
            storyDate:e.target.value === 'digest' ? today() : null, feedSelection:clearDrill({asOf:undefined})})}>
            <option value="latest">精选 · 近 7 天</option>
            <option value="hot">事件热榜 · 近 48 小时</option>
            {!social && <option value="digest">日报 · 上海时间 08:00</option>}
          </select>
        </label>
        {storyView === 'digest' && <label className="wb-field">日报日期
          <input className="wb-input" type="date" max={today()} value={storyDate || today()}
            onChange={e => { if (e.target.value) update({...scope, storyDate:e.target.value, feedSelection:clearDrill({asOf:undefined})}); }}/>
        </label>}
        {social ? <label className="wb-field">社媒平台
          <select className="wb-select" value={s?.platform || ''} onChange={e =>
            patch({platform:e.target.value as ReportFeedSelection['platform'] || undefined,sourceId:undefined})}>
            <option value="">全部社媒</option><option value="reddit">Reddit</option><option value="x">X</option>
            <option value="bluesky">Bluesky</option>
          </select>
        </label> : <label className="wb-field">资讯频道
          <select className="wb-select" value={sourceGroup || ''} onChange={e => update({...scope,
            sourceGroup:e.target.value,feedSelection:clearDrill({sourceId:undefined})})}>
            <option value="">全部资讯频道</option>
            {sourceGroup && !Object.hasOwn(SOURCE_GROUPS,sourceGroup) && <option value={sourceGroup}>{sourceGroup}</option>}
            {Object.entries(SOURCE_GROUPS).map(([key, meta]) => <option key={key} value={key}>{meta.zh}</option>)}
          </select>
        </label>}
        {s && !social && <label className="wb-field">来源等级
          <select className="wb-select" value={s.tier || ''} onChange={e => patch({tier:e.target.value as ReportFeedSelection['tier'] || undefined})}>
            <option value="">全部等级</option><option value="T1">T1</option><option value="T1_5">T1.5</option><option value="T2">T2</option>
          </select>
        </label>}
        {s && <label className="wb-field">内容语言
          <select className="wb-select" value={s.language || ''} onChange={e => patch({language:e.target.value || undefined})}>
            <option value="">全部语言</option><option value="zh">中文</option><option value="en">英文</option>
            {s.language && !['zh','en'].includes(s.language) && <option>{s.language}</option>}
          </select>
        </label>}
      </div>
      {hasDrill && <p>已带入图表筛选，修改基础范围时会清除。</p>}
    </>}
    {s && <footer>
      {s.asOf && storyView !== 'digest' && <span>列表截止 {time(s.asOf)}（上海时间）</span>}
      {cards && <button type="button" className="auth-link" onClick={() => patch({cards:undefined,asOf:undefined})}>改用近 7 天精选</button>}
      {!cards && s.asOf && storyView !== 'digest' && <button type="button" className="auth-link"
        onClick={() => patch({asOf:undefined})}>更新至当前时间</button>}
      {!cards && s.sourceId && <button type="button" className="auth-link" onClick={() => patch({sourceId:undefined})}>不限来源</button>}
      {hasDrill && <button type="button" className="auth-link" onClick={() => patch({})}>清除图表筛选</button>}
    </footer>}
  </section>;
}

export function BulletinReview({discovery}: {discovery: ResourceDiscoveryResponse}) {
  const s = discovery.storiesChannel;
  const version=feedVersionParts(s.dataVersion);
  const label = s.unit === '条' ? '条内容' : '个事件';
  return <section className="rw-bulletin" aria-label="简报资料核对">
    <header><strong>{s.label || discovery.recommendation.primaryLabel}</strong></header>
    {s.status === 'unavailable' ? <p role="alert">{s.message || '未能核对来源，请重试。'}</p> : <>
      <p>{time(s.windowFrom)} 至 {time(s.windowTo)}（上海时间，截止不含）</p>
      <div className="rw-bulletin-counts">
        <strong>纳入 {s.eventCount} {label}</strong>
        <span>{s.independentSourceCount} 个来源</span>
        <span>列表候选 {s.candidateCount ?? s.eventCount}</span>
        {!!s.excluded && <span>关键词排除 {s.excluded}</span>}
        {!!s.unavailable && <span>失效或不可见 {s.unavailable}</span>}
      </div>
      <p>{discovery.recommendation.rationale}</p>
      {s.unit==='条' && <p>截止时间限定入选条目。若只有互动数更新，报告会采用生成时的最新收录值并注明变化。范围、权限或正文变化仍需重新核对。</p>}
      {s.capped && <p>本次筛选只覆盖列表内的候选。可指定来源进一步核查。</p>}
      {!!s.samples.length && <ol>{s.samples.map(sample => <li key={sample.storyKey}>
        <strong>{sample.title}</strong>
        <p>{sample.sourceLabel} · {sample.publishedAt ? time(sample.publishedAt) : '发布时间待核实'}
          {s.unit !== '条' && ` · ${sample.sourceCount} 个来源跟进`}</p>
      </li>)}</ol>}
      {!!s.topChannels.length && <footer>{s.topChannels.map(({channel,count}) =>
        <span key={channel}>{SOURCE_GROUPS[channel as keyof typeof SOURCE_GROUPS]?.zh ?? platforms[channel as keyof typeof platforms] ?? channel} {count}</span>
      )}</footer>}
      {version && <p>资料指纹 <code>{version.selection}</code> · 可在报告的「范围与口径」和导出文件中核对。
        {version.metrics && <> 互动数据另行记录，版本为 <code>{version.metrics}</code>。</>}
      </p>}
      {s.dataVersion && <details><summary>资料版本</summary><code>{s.dataVersion}</code></details>}
    </>}
  </section>;
}
