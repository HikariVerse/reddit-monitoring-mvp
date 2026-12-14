import { useI18n } from '@/i18n/translations';

type FeedbackRow = {product:string; attribute:unknown; polarity:string; documents:unknown};
export function FeedbackMatrix({rows,refsByRow,open}:{
  rows:FeedbackRow[];
  refsByRow:Array<string|undefined>;
  open:(id:string,title:string)=>void;
}) {
  const {t}=useI18n();
  const products=[...new Set(rows.map(r=>r.product))];
  const attributes=[...new Set(rows.map(r=>String(r.attribute)))];
  const matrix=new Map<string, Map<string,number[]>>();
  rows.forEach((row,index)=>{
    const cells=matrix.get(row.product) ?? new Map<string,number[]>();
    const key=String(row.attribute);
    cells.set(key,[...(cells.get(key)??[]),index]);
    matrix.set(row.product,cells);
  });
  return <div className="feedback-grid">
    <table>
      <caption>{t('Documents per attribute and direction. A dash means unknown.', '按同一属性横向核对各型号。数字为对应方向的原文篇数，— 表示缺少依据。')}</caption>
      <thead><tr><th scope="col">{t('Attribute','属性')}</th>{products.map(p=><th scope="col" key={p}>{p || '—'}</th>)}</tr></thead>
      <tbody>{attributes.map(attr=><tr key={attr}>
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
  </div>;
}
