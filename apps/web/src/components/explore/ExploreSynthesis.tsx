import type { ExplorePanelId } from '../../../../../packages/contracts/src/explore';
import { checkStatus, type SourceCheck } from '../../../../../packages/contracts/src/source-synthesis';
import type { ExploreResearchPlatform } from './exploreSources';
import './explore-synthesis.css';

interface Props {
  checks:SourceCheck[];
  onEvidence:(studyId:string,evidenceId:string,title:string)=>void;
  onPanel:(panel:ExplorePanelId,platform?:ExploreResearchPlatform)=>void;
}

function Check({check,onEvidence,onPanel}:Pick<Props,'onEvidence'|'onPanel'> & {check:SourceCheck}) {
  return <article className="explore-check" data-state={check.status}>
    <h3><span>{checkStatus[check.status]}</span> {check.title}</h3>
    <p>{check.explanation}</p>
    <div>{check.signals.map(s=>
      <button key={s.platform+'-'+s.direction} type="button"
        onClick={()=>s.evidenceId?onEvidence(s.studyId,s.evidenceId,check.title):onPanel(s.panel,s.platform)}>
        {s.summary} · {s.evidenceId?'核对原文':'查看基线'} →
      </button>)}</div>
  </article>;
}

export function ExploreSynthesis({checks,onEvidence,onPanel}:Props) {
  const [first,...rest]=checks;
  if(!first) return null;
  if(first.status==='gap') return <small className="explore-reading-gap">{first.title}。{first.explanation}</small>;
  return <section aria-label="跨来源核查" className="explore-checks">
    <Check check={first} onEvidence={onEvidence} onPanel={onPanel}/>
    {rest.length>0 && <details><summary>其他跨来源线索 · {rest.length}</summary>
      {rest.map(check=><Check key={check.title} check={check} onEvidence={onEvidence} onPanel={onPanel}/>)}
    </details>}
  </section>;
}
