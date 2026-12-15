import { useContext } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { useI18n } from '@/i18n/translations';
import { ExploreGuideContext } from '../workbench/exploreGuideContext';
import './result-guide.css';

const ink='var(--ds-signal)';
const accent='var(--ds-brand-accent)';
const paper='var(--ds-surface)';
const rule='var(--ds-border)';
type Item = 'findings'|'catalog'|'trial'|'report';

function SymbolFor({item}:{item:Item}) {
  return <svg viewBox="0 0 64 44" width="64" height="44" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    <rect width="64" height="44" rx="7" fill="var(--ds-selected)"/>
    {item==='findings' && <>
      <rect x="8" y="8" width="37" height="27" rx="3" stroke={rule} fill={paper}/>
      <path stroke={rule} strokeWidth="2" d="M13 14h20 M13 29h13"/>
      <rect x="12" y="19" width="25" height="5" rx="1" fill={accent}/>
      <circle cx="42" cy="21" r="9" stroke={ink} strokeWidth="2" fill={paper}/>
      <path d="M49 28l7 7" stroke={ink} strokeWidth="4"/>
      <path d="M38 19h8m-8 4h6" stroke={ink} strokeWidth="2"/>
    </>}
    {item==='catalog' && <>
      <rect x="7" y="7" width="50" height="30" rx="4" fill={paper} stroke={rule}/>
      <rect x="10" y="11" width="14" height="6" rx="2" fill={ink}/>
      <path d="M12 23h10m-10 6h8" stroke={rule} strokeWidth="3"/>
      <path d="M28 10v24" stroke={rule}/>
      <rect x="33" y="22" width="5" height="10" rx="1" fill={ink}/>
      <rect x="40" y="14" width="5" height="18" rx="1" fill={accent}/>
      <rect x="47" y="18" width="5" height="14" rx="1" fill={ink}/>
    </>}
    {item==='trial' && <>
      <rect x="7" y="7" width="50" height="30" rx="4" fill={paper} stroke={rule}/>
      <rect x="12" y="14" width="20" height="6" rx="1.5" fill={ink} opacity=".6"/>
      <rect x="12" y="24" width="20" height="6" rx="1.5" fill={ink}/>
      <rect x="34" y="24" width="13" height="6" rx="1.5" fill={accent}/>
      <path d="M43 13h8m-4-4v8" stroke={ink} strokeWidth="2.5"/>
    </>}
    {item==='report' && <>
      <rect x="20" y="8" width="27" height="32" rx="3" fill={paper} stroke={rule} transform="rotate(11 33 24)"/>
      <rect x="16" y="4" width="27" height="33" rx="3" fill={paper} stroke={ink}/>
      <path d="M22 10h12 M22 28h16m-16 4h12" stroke={rule} strokeWidth="2"/>
      <path d="M22 22l5-5 5 3 6-7" fill="none" stroke={ink} strokeWidth="2"/>
      <circle cx="46" cy="28" r="8" fill={accent}/>
      <path d="M42 28l3 3 5-6" fill="none" stroke="var(--ds-on-brand-accent)" strokeWidth="2"/>
    </>}
  </svg>;
}

interface GuideProps {
  findings:()=>void;
  catalog?:()=>void;
  trial?:()=>void;
  report?:()=>void;
}

export function ExploreResultGuide(actions:GuideProps) {
  const host=useContext(ExploreGuideContext);
  const {t}=useI18n();
  if(!host) return null;
  const entries:Record<Item,[string,string]>={
    findings:[t('Read findings','读研究发现'),t('Check sources and passages','对照来源，核对原文')],
    catalog:[t('Browse analysis','查分析明细'),t('Find a chart or table','按问题找图表与数据')],
    trial:[t('Test a term','试算补查'),t('Compare added and lost items','看证据增减，再改条件')],
    report:[t('Prepare report','准备报告'),t('Review scope and settings','确认范围与生成选项')],
  };
  return createPortal(<nav className="result-guide" aria-label={t('Result guide','结果导览')}>
    <h3>{t('Result guide','结果导览')}</h3>
    {(Object.keys(entries) as Item[]).map(item=>{
      const action=actions[item];
      if(!action)return null;
      const [title,detail]=entries[item];
      return <button key={item} type="button" data-guide={item} onClick={action}>
        <SymbolFor item={item}/>
        <span><strong>{title}</strong><small>{detail}</small></span>
        <ChevronRight size={13} aria-hidden="true"/>
      </button>;
    })}
  </nav>,host);
}
