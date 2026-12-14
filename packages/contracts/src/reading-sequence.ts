import type { ExplorePanelId as Panel } from "./explore";
import type { SourceCheck } from "./source-synthesis";
import { questionPanels, type ExploreFinding } from "./explore-plan";
import { intent } from "./explore-intent";

type Input = { findings:ExploreFinding[]; isEvent:boolean; source:string; decision?:Panel };

const category:Record<Panel,string>={
  P01:"volume",P02:"quality",P03:"audience",P04:"language",P05:"language",P06:"contribution",
  P07:"anomaly",P08:"event",P09:"evaluation",P10:"need",P11:"pain",P12:"price",P13:"brand",P14:"feature",
};
const complements:Partial<Record<Panel,Panel[]>>={
  P01:["P07","P06"], P02:["P01"], P03:["P05"], P04:["P05"], P05:["P06","P03"],
  P07:["P01","P08","P06"], P09:["P11","P14"], P10:["P11","P12"],P11:["P10","P14"],
  P12:["P10"], P13:["P14"], P14:["P13","P11"],
};

/** Rank within each source. A large stream cannot outweigh a small direct answer.
 * The first read uses distinct proof sets and selects compatible follow-ups.
 * Unselected supported panels stay reachable in the full reading and directory. */
export function readingSequence(inputs:Input[], question:string, checks:SourceCheck[]=[]){
  const wanted=questionPanels(question);
  const kind=intent(question);
  const focus=wanted[0];
  const corroborated=new Set(checks.filter(c=>c.status==="agreement" || c.status==="conflict")
    .flatMap(c=>c.signals.map(s=>s.panel)));
  const scores=new Map<Panel,{score:number; rich:boolean; proof:boolean; keys:Set<string>; sources:Set<string>}>();
  for(const {source,isEvent,decision,findings} of inputs){
    for(const [index,f] of findings.entries()){
      const id=f.panel;
      const rich=id===decision;
      const proof=f.status==="supported";
      const score=(rich?5:0)+(proof?4:f.status==="gap"?-5:0)+Math.min(10,f.strength)+
        (f.support && f.support<2?-2:0)+(isEvent?-1:0)+1/(index+1);
      const row=scores.get(id)??{score:-Infinity,proof:false,rich:false,keys:new Set<string>(),sources:new Set<string>()};
      row.score=Math.max(row.score,score);
      row.rich ||=rich;
      row.proof ||=proof;
      const key=f.membership||f.evidenceId;
      if(key)row.keys.add(source+"|"+key);
      if(f.status!=="gap")row.sources.add(source);
      scores.set(id,row);
    }
  }
  const rank=(panel:Panel)=>{
    const row=scores.get(panel)!;
    const position=wanted.indexOf(panel);
    const relevance=position===0?40:position>0?18/position:0;
    return relevance+row.score+(corroborated.has(panel)?8:0)+Math.min(2,row.sources.size-1);
  };
  const all=[...scores.keys()].sort((a,b)=>rank(b)-rank(a)||a.localeCompare(b));
  const lead=all[0];
  const isComparison=kind==="compare" && (focus==="P13"||focus==="P14");
  const directPair=isComparison && scores.get("P13")?.proof;
  const missing=!!focus && !scores.has(focus);
  const indirectPair=isComparison && !directPair && focus==="P13";
  const general=!wanted.length;
  const related=new Set([...(wanted.length?wanted:[]),...(complements[focus??lead]??[])]);
  const used=new Set<string>();
  const groups=new Set<string>();
  const selected:Panel[]=[];
  let cells=0;
  for(const panel of all) {
    const row=scores.get(panel)!;
    const asked=wanted.includes(panel);
    if(missing && !related.has(panel) && !corroborated.has(panel))continue;
    if(selected.length) {
      if(!general && !related.has(panel) && !corroborated.has(panel))continue;
      if(!row.sources.size || (!row.proof && !asked && !corroborated.has(panel))) continue;
      if(!asked && groups.has(category[panel]))continue;
      if(row.keys.size && [...row.keys].every(k=>used.has(k)))continue;
      if(general && row.score<7 && !corroborated.has(panel))continue;
      // Do not fill a direct-model question with unrelated brand or pain charts.
      if(isComparison && !asked && !corroborated.has(panel))continue;
      if(indirectPair && panel==="P14" && !row.rich)continue;
      if(kind==="promotion" && !["P01","P07","P12"].includes(panel)) continue;
      if(panel==="P07" && !asked && row.score<8)continue;
    }
    // Count independent blocks of evidence, not the number of sources or available tabs.
    const cost=row.rich || row.sources.size>1 ? 2 : 1;
    if(selected.length && cells+cost>(general?3:4) && !corroborated.has(panel))continue;
    cells+=cost;
    selected.push(panel);
    groups.add(category[panel]);
    row.keys.forEach(k=>used.add(k));
    if(kind==="ambiguous")break;
  }
  const scope=kind==="promotion"?"promotion":kind==="trend"?"change":isComparison?"models":
    kind==="pain"?"experience":focus==="P10"?"needs":focus==="P12"?"price":focus==="P14"?"features":
    kind==="ambiguous"?"ambiguous":"overview";
  return {all,selected,scope,focus,missing,indirectPair,hasDecision:!!scores.get(lead)?.rich};
}
