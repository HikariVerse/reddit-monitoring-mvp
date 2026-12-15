import { useState, type ReactNode } from 'react';
import { ArrowUpRight, Check, Link2 } from 'lucide-react';
import type { DecisionReport, ReportCase } from '../../../../../packages/contracts/src/report-purpose';
import { evidenceSource } from '../../../../../packages/contracts/src/report-presentation';
import type { ReportDetailDto, ReportEvidenceItem } from '../../api/reports';
import { safeHttpUrl } from '../../lib/sourceLabels';
import type { InspectEvidence } from './ReportBrief';
import './decision-reader.css';

type Props={
  report:ReportDetailDto;
  decision:DecisionReport;
  evidence:Map<string,ReportEvidenceItem>;
  printing:boolean;
  open:InspectEvidence;
  allowCopy:()=>Promise<boolean>;
};

const statuses: Record<DecisionReport['status'], string>={
  supported:'有直接依据',partial:'仅有部分依据',insufficient:'证据有限',
  not_detected:'本次未找到直接依据',missing_data:'缺少必要资料',results:'检索简报',
};

// Highlight only literal substrings already present in the quoted passage.
// Keep the original spacing, case and punctuation, including across matches.
function passage(item:ReportCase){
  const fragments:ReactNode[]=[];
  const terms=[...new Set(item.highlights.filter(word=>word.trim()))].sort((a,b)=>b.length-a.length);
  let offset=0;
  while(offset<item.quote.length){
    let start=item.quote.length,word='';
    for(const term of terms){
      const match=item.quote.indexOf(term,offset);
      if(match!==-1 && match<start){start=match;word=term;}
    }
    if(start>offset)fragments.push(item.quote.slice(offset,start));
    if(!word)break;
    fragments.push(<mark key={start}>{word}</mark>);
    offset=start+word.length;
  }
  return fragments;
}

function Citation({item,source,open,allowCopy}:Pick<Props,'open'|'allowCopy'> & {
  item:ReportCase;source?:ReportEvidenceItem;
}){
  const [copied,setCopied]=useState(false);
  const [fallback,setFallback]=useState('');
  const url=safeHttpUrl(source?.url);
  async function copy(){
    setFallback('');
    if(!await allowCopy())return;
    const anchor=new URL(window.location.pathname,window.location.origin);
    anchor.hash='evidence='+encodeURIComponent(item.evidenceId);
    try{
      await navigator.clipboard.writeText(anchor.href);
      setCopied(true);
      window.setTimeout(()=>setCopied(false),1800);
    }catch{setFallback(anchor.href);}
  }
  return <article className="dr-case" data-tone={item.tone}>
    <div className="dr-line">
      {item.label && <span className="dr-tag">{item.label}</span>}
      {item.title && item.title!==item.label && <h3>{item.title}</h3>}
    </div>
    {item.quote && <blockquote>{passage(item)}</blockquote>}
    {item.reason && item.reason!==item.title && <p>{item.reason}</p>}
    {source && <footer className="dr-line">
      <span>{evidenceSource(source)}{source.publishedAt && ' · '+source.publishedAt.slice(0,10)}</span>
      <button type="button" onClick={()=>open([source.id],item.title || '引用内容',undefined,'executive_summary')}>核对摘录</button>
      {url && <a href={url} target="_blank" rel="noopener noreferrer">打开原文 <ArrowUpRight size={13}/></a>}
      <button type="button" className="dr-copy" onClick={()=>void copy()} title="仅有报告访问权限的人可以打开">
        {copied?<Check size={13}/>:<Link2 size={13}/>}{copied?'已复制':'复制引用链接'}
      </button>
      {fallback && <input aria-label="引用链接" value={fallback} readOnly onFocus={e=>e.target.select()}/>}
    </footer>}
  </article>;
}



export function DecisionReader({report,decision:d,evidence,printing,open,allowCopy}:Props){
  const [expanded,setExpanded]=useState<number[]>([]);
  const [methods,setMethods]=useState(false);
  const digest=d.purpose==='digest'||d.status==='results';
  const gap=d.purpose==='return_rate'||d.status==='missing_data';
  const simulated=report.title.startsWith('【模拟】')||report.scopes.some(s=>s.sourceLabel.includes('模拟资料'))
    || report.evidence.some(e=>e.title.startsWith('【模拟】'))
    || d.coverage.some(c=>/模拟/.test(c.label+c.basis)) || d.limitations.some(line=>line.includes('模拟'));
  const targeted=d.coverage.some(c=>/勾选|定向|选定|手选/.test(c.basis))
    || d.limitations.some(line=>/勾选|定向选样/.test(line));
  const question=d.question.trim();
  const title=digest?report.title:question || report.title;
  const unique=(lines:string[])=>[...new Set(lines.filter(line=>line?.trim()))];
  const context=unique(report.scopes.map(s=>s.query)).filter(q=>q!==title);
  const labels=unique([d.headline,d.basis]).filter(x=>x!==title);
  const steps=unique([d.action,...d.nextSteps]).filter(x=>x!==d.missing && !labels.includes(x));
  const gaps=unique([d.missing,...d.limitations]).filter(x=>!labels.includes(x));
  const counts=d.coverage;
  const shown=new Set<string>();
  const nonempty=d.groups.map((g,i)=>({...g,i,items:g.items.filter(item=>{
    if(shown.has(item.evidenceId))return false;
    shown.add(item.evidenceId);
    return true;
  })})).filter(g=>g.items.length);
  const cite=(item:ReportCase)=><Citation key={item.evidenceId} item={item} source={evidence.get(item.evidenceId)} open={open} allowCopy={allowCopy}/>;
  return <div className="rw-reader-grid is-wide">
    <article className="rw-reader-article ds-card dr-paper" id="report-sec-executive_summary" tabIndex={-1}>
      <header className="dr-heading">
        <div className="dr-line">
          <strong>{digest?'检索简报':gap?'缺少必要资料':statuses[d.status]}</strong>
          <time dateTime={report.createdAt}>{report.createdAt.slice(0,10)}</time>
          {targeted && <span>定向选样</span>}
          {!!context.length && <span>{context.join(' · ')}</span>}
        </div>
        {simulated && <p className="dr-warning">模拟资料，仅供演示。</p>}
        <h1>{title}</h1>
        {labels.map((line,i)=><p key={line} className={i===0?'dr-answer':''}>{line}</p>)}
      </header>
      <div className="dr-review">
        {counts.map(c=><div className="dr-line" key={c.scopeId}>
          <strong>{c.label}</strong>
          <span>核对 {c.reviewed.toLocaleString()} / {c.available.toLocaleString()} 条{!c.complete?' · 部分覆盖':''}</span>
          <span>{digest?'列出':'直接相关'} {c.matched.toLocaleString()} 条</span>
        </div>)}
      </div>
      {(!!gaps.length || !!steps.length) && <div className="dr-plan">
        {gaps.length>0 && <section><h2>{digest?'范围限制':'还缺什么'}</h2><p>{gaps[0]}</p></section>}
        {steps.length>0 && <section><h2>{digest?'继续查看':'下一步'}</h2><p>{steps[0]}</p></section>}
      </div>}
      {nonempty.length>1 && <nav aria-label="按原文分组查看" className="dr-line">
        {nonempty.map(g=><a key={g.i} href={'#report-sec-group-'+g.i}>{g.title} <span>{g.items.length}</span></a>)}
      </nav>}
      {nonempty.map(({title,description,items,i})=>{
        const all=printing||expanded.includes(i);
        return <section className="dr-group" key={i} id={'report-sec-group-'+i} tabIndex={-1}>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
          {(all?items:items.slice(0,3)).map(cite)}
          {items.length>3 && <button type="button" aria-expanded={all} onClick={()=>
            setExpanded(old=>all?old.filter(n=>n!==i):[...old,i])}>
            {all?'收起本组':'再看 '+(items.length-3)+' 条'}
          </button>}
        </section>;
      })}
      {steps.length>1 && <section><h2>后续核查</h2><ul>{steps.slice(1).map(line=><li key={line}>{line}</li>)}</ul></section>}
      <details className="dr-method" open={methods || printing} onToggle={e=>{if(!printing)setMethods(e.currentTarget.open);}}>
        <summary>核对范围、方法与局限</summary>
        {counts.map(c=>{
          const range=report.scopes.find(s=>s.id===c.scopeId)?.range;
          const dates=unique([range?.from?.slice(0,10) || '',range?.to?.slice(0,10) || '']);
          return <p key={c.scopeId}><b>{c.label}</b>{dates.length?' · '+dates.join(' 至 '):''} · {c.basis}</p>;
        })}
        <ul>{unique([...d.method,...gaps.slice(1)]).map(line=><li key={line}>{line}</li>)}</ul>
        {!!report.evidence.length && <button type="button" onClick={()=>open(report.evidence.map(e=>e.id),'本报告保存的原文')}>查看全部已保存摘录（{report.evidence.length}）</button>}
      </details>
    </article>
  </div>;
}
