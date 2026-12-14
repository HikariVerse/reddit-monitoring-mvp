import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { useAiEventsQuery } from '../../api/ai-client';
import { useFeedHotQuery, useStoryInsightsQuery } from '../../api/hooks';
import { useI18n } from '../../i18n/translations';
import { decodeHtmlEntities } from '../../lib/sourceLabels';

type Status = {isPending:boolean; isError:boolean; refetch:() => Promise<unknown>};

export function FeedOverview({navigate}: {navigate:(url:string)=>void}) {
  const {t, lang} = useI18n();
  const news = useStoryInsightsQuery({view:'hot',channelScope:'info',lang});
  const social = useFeedHotQuery({channelScope:'social',window:'48h',limit:1},true);
  const releases = useAiEventsQuery({limit:1});
  const latest = releases.data?.items[0];
  const status = latest && {
    announced_future:t('Announced','已预告'),released:t('Released','已发布'),
    deprecated:t('Deprecated','已弃用'),retired:t('Retired','已下线'),
  }[latest.eventStatus];
  const attribution = latest && {
    official:t('Official','官方来源'),historical_verified:t('Historical check','历史核验'),
    manual_verified:t('Editorial check','人工核验'),
  }[latest.sourceTier];
  const section = (result:Status,title:string,action:string,value:string,caption:string) => (
    <div className="feed-overview-item">
      <button type="button" className="feed-overview-link" onClick={() => navigate(action)}>
        <span>{title}<ArrowUpRight size={14} aria-hidden="true"/></span>
        {result.isPending ? <span role="status">{t('Loading…','读取中…')}</span> :
          result.isError ? <span>{t('Unavailable','暂时无法读取')}</span> : <>
            <strong>{value}</strong>
            <span className="feed-overview-caption">{caption}</span>
          </>}
      </button>
      {result.isError && <button type="button" className="auth-link" onClick={() => void result.refetch()}>
        <RefreshCw size={13} /> {t('Retry','重试')}</button>}
    </div>
  );
  const total = news.data?.sample.windowTotalCount ?? 0;
  const posts = social.data?.totalCount ?? 0;
  const top = news.data?.hotKeywords.items[0];
  return <section className="feed-overview" aria-label={t('Across all channels','全频道动态')}>
    {section(news,t('News · 48h','资讯 · 48 小时'),'/app/feed?scope=info&view=hot',
      t(`${total} events`,`${total} 个去重事件`), top ? t(`${top.displayTerm} in ${top.eventCount} events`,
        `${top.displayTerm} 涉及 ${top.eventCount} 个事件`) : t('See coverage by source','查看来源跟进情况'))}
    {section(social,t('Social · 48h','社媒 · 48 小时'),'/app/feed?scope=social&view=hot-v2&window=48h',
      t(`${posts} ranked posts`,`${posts} 条参与排序`),posts ?
        t('Engagement across up to 300 candidates','按互动排序，最多 300 条候选') : t('No eligible posts yet','暂无符合榜单条件的帖子'))}
    {section(releases,t('AI · latest entry','AI 发布情报 · 最近事件'),latest ? '/ai?event='+encodeURIComponent(latest.id) : '/ai',
      latest ? decodeHtmlEntities(latest.title) : t('No public events','暂无公开事件'),
      latest ? [latest.datePrecision === 'month' ? latest.eventDate?.slice(0,7) : latest.datePrecision === 'day' ? latest.eventDate : '',status,attribution].filter(Boolean).join(' · ') :
        t('See publication history','查看发布记录'))}
  </section>;
}
