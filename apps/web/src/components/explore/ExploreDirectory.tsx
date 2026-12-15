import { useRef, useState, type Ref } from 'react';
import { ArrowRight, ChartNoAxesCombined, Check, ChevronLeft, ChevronRight, LayoutGrid, MessagesSquare, ScanText, Search, Sparkles, Tags, Users, Waypoints } from 'lucide-react';
import { useI18n } from '@/i18n/translations';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '../ui/dialog';
import { Button } from '../ui/button';
import { EXPLORE_SHORT_NAMES as short, EXPLORE_PANEL_META, EXPLORE_SCENARIO_LIST, type ExploreTopicId } from './explorePanelMeta';
import type { ExplorePanelId as Panel } from '../../../../../packages/contracts/src/explore';

const icons={overview:ScanText,market:ChartNoAxesCombined,topics:MessagesSquare,needs:Users,brands:Waypoints,opportunities:Tags};

const questions:Record<Panel,[string,string,string]> = {
  P01:['How did discussion volume change?','讨论量什么时候变化？','趋势 增长 命中 每日 trend change volume'],
  P02:['Are duplicates skewing the result?','重复内容影响有多大？','去重 重复 质量 duplicate'],
  P03:['Where are people engaging?','哪些社区参与更多？','来源 受众 点赞 channel audience'],
  P04:['What phrases could refine the search?','哪些表达可用来补查？','关键词 扩词 词频 短语 phrase terms'],
  P05:['What topics recur?','大家反复在谈什么？','主题 代表帖 话题 原文 topics'],
  P06:['Which topics or hours stand out?','哪些话题或时段变化大？','贡献 星期 时段 时间 热图 rhythm contribution heatmap'],
  P07:['Which days departed from baseline?','哪些天偏离历史基线？','异常 高峰 峰值 波动 surge baseline spike'],
  P08:['How long did the event last?','事件持续了多久？','事件 突发 生命周期 events duration'],
  P09:['How do clear opinions split?','明确评价中正负各多少？','口碑 差评 负评 好评 情感 评价 sentiment reviews'],
  P10:['What do people explicitly ask for?','用户明确提出哪些要求？','需求 选购 求助 请求 建议 needs'],
  P11:['What goes wrong during use?','哪些使用障碍反复出现？','痛点 故障 体验 投诉 问题 pain trouble'],
  P12:['Budget, offer or purchase?','预算、报价还是实付？','价格 预算 报价 实付 促销 折扣 成交 金额 budget price deals'],
  P13:['Which models are compared directly?','哪些型号被直接比较？','品牌 竞品 对比 型号 替代 竞对 brand models compare'],
  P14:['What works better in each setting?','同一属性在哪些场景下被提及？','属性 矩阵 场景 特征 使用条件 性能 matrix features'],
};

export function ExploreDirectory({triggerRef, source, active, focus, available, suggested, onChoose, limited=[]}:{
  triggerRef?:Ref<HTMLButtonElement>;
  source:string; active?:ExploreTopicId; focus?:Panel; available:Panel[]; suggested:Panel[];
  limited?:Panel[];
  onChoose:(topic?:ExploreTopicId, panel?:Panel)=>void;
}) {
  const {t}=useI18n();
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const search=useRef<HTMLInputElement>(null);
  const listRef=useRef<HTMLDivElement>(null);
  const title=(p:Panel)=>t(EXPLORE_PANEL_META[p].titleEn,short[p]);
  const groups=EXPLORE_SCENARIO_LIST.map(sc=>({...sc,name:t(sc.titleEn,sc.titleZh),items:sc.panels.filter(p=>available.includes(p))})).filter(g=>g.items.length);
  const group=groups.find(g=>g.id===active);
  const preferred=t('Recommended','本题优先');
  const list=group?.items ?? suggested;
  const current=focus ? list.indexOf(focus) : -1;
  const choose=(topic?:ExploreTopicId,panel?:Panel)=>{
    setOpen(false);
    setQuery('');
    onChoose(topic,panel);
  };
  const needle=query.trim().toLowerCase();
  const matches=(id:Panel,name:string)=>{
    const m=EXPLORE_PANEL_META[id];
    const key=[id,short[id],...questions[id]].join(' ').toLowerCase();
    const full=[name,key,m.titleEn,m.titleZh,m.subtitleZh,m.subtitleEn].join(' ').toLowerCase();
    if(!needle)return 1;
    if(id.toLowerCase()===needle || short[id]===needle)return 3;
    const terms=needle.split(/\s+/);
    return terms.every(t=>key.includes(t))?2:terms.every(t=>full.includes(t))?1:0;
  };
  const results=groups.map(g=>({...g,items:g.items.filter(id=>matches(id,g.name)>0)
    .sort((a,b)=>matches(b,g.name)-matches(a,g.name))})).filter(g=>g.items.length)
    .sort((a,b)=>matches(b.items[0],b.name)-matches(a.items[0],a.name));
  return <>
    <nav className="grid grid-cols-2 gap-1 border-b pb-2 sm:grid-cols-3 xl:grid-cols-6" aria-label={t('Switch topics','切换分析专题')}>
      {groups.map(g=>{
        const Icon=icons[g.id];
        const ready=g.items.filter(id=>!limited.includes(id));
        const panel=ready[0] ?? g.items[0];
        return <button key={g.id} type="button" aria-pressed={active===g.id}
          className="rounded-md p-2 text-left text-xs hover:bg-muted aria-pressed:bg-muted aria-pressed:text-primary"
          title={t(questions[panel][0],questions[panel][1])}
          onClick={()=>choose(g.id,panel)}>
          <span className="flex items-center gap-1 font-medium"><Icon size={14}/>{g.name}</span>
          <small className="mt-1 block text-text-secondary">{ready.length?title(panel):t('Limited coverage','资料有限')}</small>
        </button>;
      })}
    </nav>
    <div className="explore-directory">
    <Dialog open={open} onOpenChange={v=>{setOpen(v);if(!v)setQuery('');}}>
      <DialogTrigger ref={triggerRef} render={<Button size="sm" variant="outline"/>}>
        <LayoutGrid aria-hidden="true"/>{t('Browse analysis','分析目录')}
      </DialogTrigger>
      <DialogContent className="explore-catalog sm:max-w-4xl" aria-describedby={undefined}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing || !['ArrowUp','ArrowDown'].includes(e.key))return;
          const items=Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-item]') ?? []);
          const i=items.indexOf(e.target as HTMLButtonElement);
          if(!items.length || (e.target!==search.current && i===-1))return;
          e.preventDefault();
          const next=i+(e.key==='ArrowDown'?1:-1);
          if(next<0 || next===items.length)search.current?.focus();
          else items[next].focus();
        }}>
        <DialogTitle>{t('Browse analysis','分析目录')} · {source}</DialogTitle>
        <label className="explore-catalog-search">
          <Search size={16} aria-hidden="true"/>
          <input ref={search} type="search" aria-label={t('Search panels','搜索分析项')} placeholder={t('Find a question or metric, e.g. price, spike, model','搜索问题或指标，如预算、故障、型号')} value={query}
            onChange={e=>{setQuery(e.target.value);listRef.current?.scrollTo(0,0);}}
            onKeyDown={e=>{
              const first=results[0];
              if(e.key==='Enter' && !e.nativeEvent.isComposing && needle && first){
                e.preventDefault();choose(first.id,first.items[0]);
              }
            }}/>
        </label>
        <div className="explore-catalog-list" ref={listRef}>
          {!needle && suggested.length>0 && <div className="explore-catalog-priority">
            <button type="button" aria-current={!active&&!focus?'page':undefined} onClick={()=>choose()}><Sparkles size={15}/>{preferred}</button>
            {suggested.map(pid=><button type="button" key={pid} aria-current={!active&&focus===pid?'page':undefined} onClick={()=>choose(undefined,pid)}>{title(pid)}</button>)}
          </div>}
          {needle && <small role="status">{t('Matching analyses','匹配分析项')} · {results.reduce((n,g)=>n+g.items.length,0)}</small>}
          <div className="explore-catalog-groups">
            {results.map(g=>{
              const Icon=icons[g.id];
              return <section key={g.id}>
              <h4><button type="button" data-topic={g.id} aria-current={g.id===active&&!focus?'page':undefined} onClick={()=>choose(g.id)}>
                <Icon size={16} aria-hidden="true"/>{g.name}<ArrowRight size={14} aria-hidden="true"/>
              </button></h4>
              {g.items.map(pid=><button key={pid} type="button" data-item={pid}
                title={t(EXPLORE_PANEL_META[pid].subtitleEn,EXPLORE_PANEL_META[pid].subtitleZh)}
                aria-current={active===g.id&&pid===focus?'page':undefined} onClick={()=>choose(g.id,pid)}>
                <span>{title(pid)}<small>{t(questions[pid][0],questions[pid][1])}</small></span>
                {active===g.id&&pid===focus?<Check size={14} aria-hidden="true"/>:limited.includes(pid)?
                  <small className="explore-catalog-limited">{t('Limited','资料有限')}</small>:null}
              </button>)}
            </section>})}
          </div>
          {!results.length&&<p role="status">{t('No matching panels for this source.','该来源没有匹配的分析项。')}</p>}
        </div>
      </DialogContent>
    </Dialog>
    <div className="explore-directory-place" aria-live="polite">
      {focus ? <><button type="button" onClick={()=>choose(active)}>{group?.name??preferred}</button><ChevronRight size={13}/><strong>{title(focus)}</strong></> :
        <><strong>{group?.name??preferred}</strong><div className="explore-directory-links">
          {list.map(pid=><button key={pid} type="button" onClick={()=>choose(active,pid)}>{title(pid)}</button>)}
        </div></>}
    </div>
    {list.length>1&&<div className="explore-directory-step">
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Previous panel','上一分析项')} disabled={current<=0} onClick={()=>choose(active,list[current-1])}><ChevronLeft/></Button>
      <span>{current<0?t('All','全部'):current+1} / {list.length}</span>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={current<0?t('First panel','逐项查看'):t('Next panel','下一分析项')} disabled={current===list.length-1} onClick={()=>choose(active,list[current+1])}><ChevronRight/></Button>
    </div>}
    <Button type="button" variant="ghost" size="xs" onClick={e=>{
      const target=e.currentTarget.closest('.explore-page-wrap')?.querySelector<HTMLElement>('.explore-reading');
      target?.scrollIntoView({block:'start'});
      target?.focus({preventScroll:true});
    }}>{t('Back to findings','返回发现')}</Button>
  </div></>;
}
