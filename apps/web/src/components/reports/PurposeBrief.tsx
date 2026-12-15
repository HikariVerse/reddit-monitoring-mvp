import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, FileText, Search } from 'lucide-react';
import type { PurposeReading, ReportPurpose } from '../../../../../packages/contracts/src/report-purpose';
import type { ResourceDiscoveryResponse } from '../../api/reports';
import { EXPLORE_PLATFORMS } from '../explore/exploreSources';
import './purpose-brief.css';

const guidance:Record<ReportPurpose,string>={
  returns:'核对已经发生的退货，区分退货原因、未说明原因和仅考虑退货的经历。',
  remedies:'核对买家实际做过什么，区分有效、有限和未写明结果的尝试。',
  return_rate:'讨论中提到退货的次数不能代表退货率。计算变化需要各期同口径的订单数和退货数，这份短报会指出缺少的数据。',
  purchase:'从原文核对购买时的取舍与顾虑，保留相反的经历。',
  issues:'核对实际遇到的问题、出现情境和反例。',
  open:'根据选定资料回答问题，列出支持原文与暂时无法确认的部分。',
  digest:'保留检索范围、原文摘录和出处，不扩写分析。',
};

type Props={
  reading:PurposeReading; question:string; changeQuestion:(next:string)=>void;
  digest:boolean; choose:(mode:'results'|'decision'|'standard')=>void;
  scope:ReactNode; result:ResourceDiscoveryResponse|null;
  issue:string; notice:string|null; busy:boolean; ready:boolean; needsCheck:boolean;
  submit:()=>void; save:()=>void; back:()=>void;
};

export function PurposeBrief({reading,question,changeQuestion,digest,choose,scope,result,
  issue,notice,busy,ready,needsCheck,submit,save,back}:Props){
  const kind=digest?'digest':reading.kind;
  return <div className="ds-page pb-page">
    <header>
      <button type="button" className="ds-btn ds-btn--quiet" onClick={back}><ArrowLeft size={14}/>报告工作台</button>
      <button type="button" className="ds-btn ds-btn--ghost" disabled={busy} onClick={save}>保存草稿</button>
    </header>
    <main>
      <div className="pb-title">
        <h1>{digest?'整理检索结果':'用已有资料回答问题'}</h1>
        <button className="pb-standard" type="button" disabled={busy} onClick={()=>choose('standard')}>
          <BookOpen size={15}/>标准报告 · 设置统计章节<ArrowRight size={14}/>
        </button>
      </div>
      <section className="pb-paper">
        <div className="pb-modes" role="group" aria-label="报告形式">
          <button type="button" aria-pressed={!digest} disabled={busy} onClick={()=>choose('decision')}><FileText size={15}/>问题短报</button>
          <button type="button" aria-pressed={digest} disabled={busy} onClick={()=>choose('results')}><Search size={15}/>只导出检索结果</button>
        </div>
        {!digest && <>
          <label htmlFor="pb-question">你想确认什么？</label>
          <textarea id="pb-question" rows={2} maxLength={600} value={question} disabled={busy} onChange={e=>changeQuestion(e.target.value)}
            placeholder="例如，买家遇到哪些问题后决定退货？"/>
        </>}
        {!digest && reading.ambiguity ? <div className="pb-clarify" role="group" aria-label="澄清研究目的">
          <strong>{reading.ambiguity}</strong>
          {reading.choices?.map(choice=><button key={choice} type="button" disabled={busy} onClick={()=>changeQuestion(choice)}>{choice}</button>)}
        </div>:<p className="pb-hint" role="status">
          <Check size={16}/><span>{guidance[kind]}</span>
        </p>}
        {scope}
        {result?.platforms?.length ? <div className="pb-check" aria-label="资料匹配情况">
          {result.platforms.map(item=><p key={item.platform}>
            <strong>{EXPLORE_PLATFORMS[item.platform][1]}</strong>
            {item.onlineMatches!=null?' · 在线候选 '+item.onlineMatches.toLocaleString()+' 条':''}
            {item.archiveThreads!=null?' · 归档候选 '+item.archiveThreads.toLocaleString()+' 个讨论串':''}
            {item.state==='uncertain'?' · 尚未核实':''}
          </p>)}
        </div>:null}
        {!!issue && <p role="alert" className="wb-alert wb-alert--error">{issue}</p>}
        {notice && <p role="status">{notice}</p>}
        <footer>
          <p>仅使用已有资料，不调用生成模型，也不会启动采集。</p>
          <button type="button" className="ds-btn ds-btn--brand" disabled={!ready || busy} onClick={submit}>
            {busy?'处理中…':needsCheck?'核对资料范围':digest?'生成检索简报':'生成问题短报'}<ArrowRight size={15}/>
          </button>
        </footer>
      </section>
    </main>
  </div>;
}
