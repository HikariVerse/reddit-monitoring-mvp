/** Intentionally narrow CSV dialect for aggregate, de-identified local exports. */
export const orderHeader='SKU,市场,渠道,下单月,订单数,退回订单数,核查原因,该原因退回订单数,单笔退货成本,币种';
export const orderTemplate='\ufeff'+orderHeader+'\n示例A,US,线上,2026-01,500,25,通行与避障,6,15,USD\n示例A,US,线上,2026-02,600,24,通行与避障,4,15,USD\n';
export function compareOrders(text:string){
 const [header,...lines]=text.trim().split(/\r?\n/);
 if(header!==orderHeader||lines.length!==2)throw Error('请按模板提供同一商品的两行月度汇总。');
 const rows=lines.map(line=>{
   const parts=line.split(',').map(v=>v.trim());
   const [sku,market,channel,month,n,r,cause,k,cost,currency]=parts;
   if(parts.length!==10||!parts.every(v=>v.length>0&&v.length<=80&&!/^[=+@-]/.test(v))||
     !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||![n,r,k].every(v=>/^\d{1,9}$/.test(v))||
     !/^\d{1,6}(\.\d{1,2})?$/.test(cost)||!/^[A-Z]{3}$/.test(currency)||+n===0||+r>+n||+k>+r)throw Error('请核对月份、币种与数量。原因退回数 ≤ 总退回数 ≤ 订单数。');
   return {sku,market,channel,month,cause,currency,n:+n,r:+r,k:+k,loss:+k*Number(cost),rate:100*Number(r)/Number(n),specific:100*Number(k)/Number(n)};
 }).sort((a,b)=>a.month.localeCompare(b.month));
 const [a,b]=rows;
 if(a.month===b.month||(['sku','market','channel','cause','currency'] as const).some(k=>a[k]!==b[k]))throw Error('请使用不同下单月，保持商品、市场、渠道、核查原因与币种一致。');
 return {a,b,change:b.rate-a.rate,delta:b.specific-a.specific};
}
