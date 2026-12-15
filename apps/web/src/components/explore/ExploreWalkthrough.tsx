import { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useI18n } from '@/i18n/translations';

type Chapter = 'read' | 'evidence' | 'trial' | 'report';
const chapters: Chapter[] = ['read', 'evidence', 'trial', 'report'];
const ink = 'var(--ds-signal)';
const faint = 'var(--ds-border)';
const accent = 'var(--ds-brand-accent)';
const paper = 'var(--ds-surface)';

// The overview, evidence, term comparison and report all share the same four pictograms.
// Only the walkthrough displays illustrative data. It is separate from the live progress area.
function Graphic({ chapter }: { chapter: Chapter }) {
  const {t} = useI18n();
  const lines = (x:number, y:number, width:number) => <g stroke={faint} strokeLinecap="round" strokeWidth="5">
    <path d={`M${x} ${y}h${width} M${x} ${y+14}h${width*.72}`}/>
  </g>;
  return <svg viewBox="0 0 408 154" className="walk-figure" aria-hidden="true" focusable="false">
    <rect x="0" y="0" width="408" height="154" rx="12" fill="var(--ds-selected)" opacity=".65"/>
    {chapter==='read' && <>
      <g fill={paper} stroke={faint}>
        <rect x="18" y="16" width="219" height="122" rx="9"/>
        <rect x="247" y="16" width="143" height="122" rx="9"/>
      </g>
      <text x="34" y="41">{t('Archive hits','归档命中')}</text>
      <text x="261" y="41">{t('In this sample','入选样本')}</text>
      <path d="M34 62H221 M34 89H221 M34 116H221" stroke={faint} strokeDasharray="3 3"/>
      <path d="M34 103 L60 93 86 98 112 79 138 87 164 54 190 82 220 70 V116 H34Z" fill={ink} opacity=".1"/>
      <path className="walk-line" pathLength="1" d="M34 103 L60 93 86 98 112 79 138 87 164 54 190 82 220 70" fill="none" stroke={ink} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>
      <circle className="walk-halo" cx="164" cy="54" r="12" fill={ink} opacity=".14"/>
      <circle cx="164" cy="54" r="5.5" stroke={ink} strokeWidth="2.5" fill={accent}/>
      {[107,76,48].map((w,i)=><g key={w}>
        <rect x="262" y={58+i*23} width="110" height="10" rx="3" fill="var(--ds-border-soft)"/>
        <rect className="walk-bar" x="262" y={58+i*23} width={w} height="10" rx="3" fill={ink} opacity={1-i*.18}/>
      </g>)}
    </>}
    {chapter==='evidence' && <>
      <rect x="19" y="25" width="138" height="104" rx="9" fill={paper} stroke={faint}/>
      <text x="35" y="49">{t('User requests','具体诉求')}</text>
      <rect x="30" y="60" width="116" height="24" rx="5" fill="var(--ds-selected)"/>
      <rect x="39" y="68" width="73" height="8" rx="3" fill={ink}/>
      <path d="M39 99h80 M39 112h56" stroke={faint} strokeLinecap="round" strokeWidth="5"/>
      <path className="walk-line" d="M139 72H211 M204 65l7 7-7 7" pathLength="1" fill="none" stroke={ink} strokeWidth="2.5" strokeLinecap="round"/>
      <rect x="223" y="13" width="165" height="127" rx="9" fill={paper} stroke={faint}/>
      <text x="239" y="38">{t('Original passage','对应原文')}</text>
      {lines(241,53,116)}
      <rect className="walk-bar" x="236" y="79" width="138" height="21" rx="3" fill={accent}/>
      <text x="243" y="94" fill="var(--ds-on-brand-accent)">{t('“Need a wider fit”','“希望前掌宽一点”')}</text>
      <path d="M241 116h91" stroke={faint} strokeLinecap="round" strokeWidth="5"/>
      <path className="walk-pointer" d="M126 73l5 22 5-6 6 8 4-3-6-8 8-2Z" stroke={paper} strokeWidth="1.5" fill={ink}/>
    </>}
    {chapter==='trial' && <>
      <rect x="19" y="16" width="370" height="122" rx="10" fill={paper} stroke={faint}/>
      <text x="39" y="42">{t('Useful passages','可核查原文')}</text>
      <rect x="261" y="26" width="108" height="24" rx="6" fill="var(--ds-selected)"/>
      <text x="315" y="42" textAnchor="middle" fill={ink}>{t('+ alias','＋ 补充别称')}</text>
      {[0,1].map(i=><g key={i}>
        <text x="39" y={78+34*i}>{i?t('With','加入后'):t('Before','原条件')}</text>
        <rect x="111" y={65+34*i} width="155" height="15" rx="4" fill={ink} opacity={i?1:.52}/>
        {i===1&&<rect className="walk-bar" x="270" y="99" width="55" height="15" rx="4" fill={accent}/>}
        <text x="367" textAnchor="end" y={78+34*i}>{i?'11':'8'}</text>
      </g>)}
    </>}
    {chapter==='report' && <>
      {[0,1,2].map(i=><g key={i}>
        <rect x="28" y={16+43*i} width="127" height="34" fill={paper} stroke={faint} rx="7"/>
        <circle cx="46" cy={33+43*i} r="6" fill={i===1?'var(--chart-2)':ink} opacity={i===2?.55:1}/>
        <text x="61" y={37+43*i}>{[t('Findings','主要发现'), t('Analysis','分析图表'), t('Evidence','原文证据')][i]}</text>
      </g>)}
      <path className="walk-line" pathLength="1" d="M164 33h12q10 0 10 10v66q0 10-10 10h-12 M164 76h46m-6-6 6 6-6 6" strokeWidth="2" stroke={ink} fill="none"/>
      <rect x="224" y="10" width="145" height="133" rx="8" fill={paper} stroke={faint}/>
      <text x="240" y="36">{t('Report','研究报告')}</text>
      <path d="M241 48h82" stroke={faint} strokeWidth="5" strokeLinecap="round"/>
      {[15,27,19,38,24].map((height,i)=><rect key={height} x={240+23*i} y={101-height} rx="2" height={height} width="16" fill={i===3?accent:ink}/>)}
      {lines(242,114,101)}
    </>}
  </svg>;
}

export function ExploreWalkthrough() {
  const {t} = useI18n();
  const [index,setIndex] = useState(0);
  const [paused,setPaused] = useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hover,setHover] = useState(false);
  const tips = {
    read: [t('Start with the findings','先看发现，再看范围'),t('Use the source filters to read each sample separately. A spike in matches does not establish demand.','切换来源，分别看各自的样本。曲线上的检索高峰不能直接当成需求增长。')],
    evidence: [t('Follow a finding to its source','从一个数字回到原文'), t('Use “Check sources” or select a chart value to see the wording, product and context behind it.','点“核对原文”或可点击的图表数值，确认用户在谈哪款产品、遇到了什么问题。')],
    trial: [t('Compare before changing a query','换个说法，能多找到什么？'), t('In eligible studies, test one extra term. Compare both new and displaced passages before applying it.','有“补查试算”时，先对比新增与移出的证据。只有带入条件并重新检索，才会改变结果。')],
    report: [t('Keep the research scope','带着证据生成报告'), t('Open the report setup to check the full research scope and writing options. A reading filter does not narrow your report.','点“生成研究报告”核对研究范围与撰写选项。查看单个来源时，报告仍保留原来的研究范围。')],
  };
  const move = (by:number) => { setPaused(true); setIndex(i=>(i+by+chapters.length)%chapters.length); };
  useEffect(()=>{
    if (paused || hover) return;
    const timer = window.setInterval(()=>{
      if (!document.hidden) setIndex(i=>(i+1)%chapters.length);
    },8000);
    return ()=>window.clearInterval(timer);
  },[paused,hover]);
  const chapter = chapters[index];
  return <section className="walkthrough" aria-label={t('How to read results','结果阅读指南')}
    onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)}
    onFocus={e=>{if(e.target.matches(':focus-visible'))setPaused(true);}}
    onKeyDown={e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);}
    }}>
    <header><strong>{t('Reading guide','结果阅读指南')}</strong>
      <span>{t('Illustration','操作示例')}</span>
      <div className="walk-controls">
        <button type="button" onClick={()=>move(-1)} aria-label={t('Previous tip','上一条指南')}><ChevronLeft size={16}/></button>
        <small>{index+1} / {chapters.length}</small>
        <button type="button" onClick={()=>move(1)} aria-label={t('Next tip','下一条指南')}><ChevronRight size={16}/></button>
        <button type="button" aria-label={paused?t('Play guide','自动播放指南'):t('Pause guide','暂停指南')} onClick={()=>{setPaused(!paused);setHover(false);}}>
          {paused?<Play size={13}/>:<Pause size={13}/>}
        </button>
      </div>
    </header>
    <div key={chapter} className="walk-slide">
      <Graphic chapter={chapter}/>
      <h3>{tips[chapter][0]}</h3>
      <p>{tips[chapter][1]}</p>
    </div>
    <div className="walk-tabs" role="group" aria-label={t('Choose a tip','选择指南')}>
      {[t('Findings','看发现'),t('Sources','查原文'),t('Trial','试补查'),t('Report','做报告')].map((name,i)=>
        <button type="button" key={name} aria-pressed={i===index} onClick={()=>move(i-index)}>{name}{i===index&&<ArrowRight aria-hidden="true" size={12}/>}</button>)}
    </div>
  </section>;
}
