import { ArrowRight, CalendarRange, GitCompareArrows, ShieldCheck, ShieldQuestion } from 'lucide-react';
import type { ExplorePanelId } from '../../../../../packages/contracts/src/explore';
import { checkStatus, type SourceCheck } from '../../../../../packages/contracts/src/source-synthesis';
import { useI18n } from '@/i18n/translations';
import { Button } from '../ui/button';
import type { ExploreResearchPlatform } from './exploreSources';
import './explore-synthesis.css';

interface Props {
  checks:SourceCheck[];
  onEvidence:(studyId:string,evidenceId:string,title:string)=>void;
  onPanel:(panel:ExplorePanelId,platform?:ExploreResearchPlatform)=>void;
}

type Signal=SourceCheck['signals'][number];
const oneDay=86_400_000;

// Dates describe the observation interval. They do not imply complete collection on every day.
function EvidenceRows({signals,title,onEvidence,onPanel}:Pick<Props,'onEvidence'|'onPanel'> & {signals:Signal[]; title:string}) {
  const {t}=useI18n();
  const windows=signals.flatMap(s=>s.period?[s.period]:[]);
  const start=Math.min(...windows.map(w=>Date.parse(w.from)));
  const end=Math.max(...windows.map(w=>Date.parse(w.to)))+oneDay;
  const point=(date:string)=>100*(Date.parse(date)-start)/(end-start);
  return <ul className="source-check-rows">
    {signals.map(s=>{
      const span=s.period;
      const source=s.sourceName||s.platform;
      const counts=s.total!==undefined && (s.kind==='brand'||s.kind==='phrase');
      const action=s.evidenceId?t('Check sources','核对原文'):t('See baseline','查看基线');
      return <li key={s.studyId+'-'+s.direction}>
        <div className="source-check-figure">
          <b>{source}</b>
          {counts ? <span><strong>{s.support.toLocaleString()}</strong> / {s.total!.toLocaleString()} {s.platform==='web'?t('events','个事件'):t('items','条样本')}</span> :
            <span>{s.detail??s.summary}</span>}
        </div>
        <div className="source-check-window">
          <span><CalendarRange size={13} aria-hidden="true"/>{span ? (span.from===span.to ? span.from : span.from+' – '+span.to)+' UTC' : t('Dates unavailable','观察期未知')}</span>
          {span && <div aria-hidden="true"><i style={{left:point(span.from)+'%',right:Math.max(0,100-point(span.to)-100*oneDay/(end-start))+'%'}}/></div>}
        </div>
        <Button type="button" size="xs" variant="outline" aria-label={[source,s.detail||s.summary,action].join(' · ')}
          onClick={()=>s.evidenceId?onEvidence(s.studyId,s.evidenceId,title):onPanel(s.panel,s.platform)}>
          {action}<ArrowRight aria-hidden="true"/>
        </Button>
      </li>;
    })}
  </ul>;
}

function Check({check,onEvidence,onPanel}:Pick<Props,'onEvidence'|'onPanel'> & {check:SourceCheck}) {
  const {t}=useI18n();
  const Shield=check.status==='context'?ShieldQuestion:ShieldCheck;
  return <article className="explore-check" data-state={check.status}>
    <div className="source-check-reading">
      <div className="source-check-category">
        <GitCompareArrows size={16} aria-hidden="true"/>
        {t('Across sources','跨来源核查')} <span>{checkStatus[check.status]}</span>
      </div>
      <h3>{check.title}</h3>
      <p>{check.interpretation??check.explanation}</p>
      {check.verification && <small><Shield size={14} aria-hidden="true"/>{check.verification}</small>}
    </div>
    <EvidenceRows signals={check.signals} title={check.title} onEvidence={onEvidence} onPanel={onPanel}/>
  </article>;
}

export function ExploreSynthesis({checks,onEvidence,onPanel}:Props) {
  const {t}=useI18n();
  const [first,...rest]=checks;
  if(!first) return null;
  if(first.status==='gap') return <small className="explore-reading-gap">{first.title}。{first.explanation}</small>;
  return <section aria-label={t('Across sources','跨来源核查')} className="explore-checks">
    <Check check={first} onEvidence={onEvidence} onPanel={onPanel}/>
    {rest.length>0 && <details><summary>{t('Other leads across sources','其他跨来源线索')} · {rest.length}</summary>
      {rest.map(check=><Check key={check.title} check={check} onEvidence={onEvidence} onPanel={onPanel}/>)}
    </details>}
  </section>;
}
