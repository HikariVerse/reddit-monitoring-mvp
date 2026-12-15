import { useState } from 'react';
import { Select } from '../ui/select';
import { Button } from '../ui/button';
import { useI18n } from '@/i18n/translations';

type FeedbackRow = {product:string; attribute:unknown; polarity:string; documents:unknown};
export function FeedbackMatrix({rows,refsByRow,open}:{
  rows:FeedbackRow[];
  refsByRow:Array<string|undefined>;
  open:(id:string,title:string)=>void;
}) {
  const {t}=useI18n();
  const [page,setPage]=useState(0);
  const [first,setFirst]=useState('');
  const [second,setSecond]=useState('');
  const all=[...new Set(rows.map(r=>r.product))];
  const selected=[first,second].filter(p=>all.includes(p) && p);
  const limit=6;
  const pages=Math.ceil(all.length/limit);
  const current=Math.max(0,Math.min(page,pages-1));
  const products=selected.length ? selected : all.slice(current*limit,(current+1)*limit);
  const attributes=[...new Set(rows.map(r=>String(r.attribute)))];
  const matrix=new Map<string, Map<string,number[]>>();
  rows.forEach((row,index)=>{
    const cells=matrix.get(row.product) ?? new Map<string,number[]>();
    const key=String(row.attribute);
    cells.set(key,[...(cells.get(key)??[]),index]);
    matrix.set(row.product,cells);
  });
  return <>
    {all.length>2 && <div className="flex flex-wrap items-center gap-2 py-2 text-xs">
      {([first,second] as const).map((value,i)=><Select key={i} controlSize="sm"
        className="max-w-full" aria-label={i?t('Compare with','对照对象'):t('Focus on','关注对象')}
        value={all.includes(value)?value:''}
        onChange={event=>(i?setSecond:setFirst)(event.target.value)}>
        <option value="">{i?t('Compare with…','对照对象…'):t('Focus on…','关注对象…')}</option>
        {all.map(name=><option key={name} value={name} disabled={name===(i?first:second)}>{name}</option>)}
      </Select>)}
      {selected.length ? <Button variant="ghost" size="sm" type="button" onClick={()=>{setFirst('');setSecond('');}}>
        {t('Show all','查看全部')} ({all.length})</Button> : pages>1 && <>
        <Button variant="ghost" size="sm" type="button" disabled={!current}
          onClick={()=>setPage(current-1)}>{t('Previous','上一组')}</Button>
        <span aria-live="polite">{current+1} / {pages}</span>
        <Button variant="ghost" size="sm" type="button" disabled={current>=pages-1}
          onClick={()=>setPage(current+1)}>{t('Next','下一组')}</Button>
      </>}
    </div>}
    <div className="feedback-grid">
    <table>
      <caption>{t('Documents per attribute and direction. A dash means unknown.', '按同一属性横向核对各型号。数字为对应方向的原文篇数，— 表示缺少依据。')}</caption>
      <thead><tr><th scope="col">{t('Attribute','属性')}</th>{products.map(p=><th scope="col" key={p}>{p || '—'}</th>)}</tr></thead>
      <tbody>{attributes.filter(attr=>products.some(p=>matrix.get(p)?.has(attr))).map(attr=><tr key={attr}>
        <th scope="row">{attr}</th>
        {products.map(product=><td key={product}>{matrix.get(product)?.get(attr)?.map(i=>{
          const row=rows[i], id=refsByRow[i];
          const label=row.polarity+' '+String(row.documents ?? '—');
          const title=[product,attr,label].join(' · ');
          return id ? <button key={i} type="button" data-tone={row.polarity} aria-label={title} onClick={()=>open(id,title)}>{label}</button>
            : <span key={i}>{label}</span>;
        }) ?? '—'}</td>)}
      </tr>)}</tbody>
    </table>
  </div></>;
}
