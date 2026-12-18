import {useState} from 'react';
import { ArrowUpRight, CheckCheck, ClipboardList, Download, ScanSearch } from 'lucide-react';
import {actions,scopedConsumer,readConsumer,topics,type ConsumerReview} from '../../../../packages/contracts/src/consumer';
import './consumer-board.css';
import {compareOrders,orderTemplate} from '../../../../packages/contracts/src/order-check';

type Account=ConsumerReview['examples'][number];
const verification={conflict:'推理与规则冲突',support:'模型支持行为陈述',uncertain:'模型无法确认'};
const roles:Record<string,string>={op:'楼主补充',post:'主帖',reply:'其他人回复',unknown:'评论'};
const jobs=['产品验收','详情页核对','售后排查'];
const states=['待复核','已安排','已复现','未复现','不适用'];
function exportText(text:string,filename='消费者研究-验证清单.md'){
 const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=filename;a.click();
 setTimeout(()=>URL.revokeObjectURL(url),3000);
}

function Orders({themes}:{themes:string[]}){
 const [summary,show]=useState('');
 async function read(file?:File){
  if(!file)return;
  try{
   if(file.size>12000)throw Error('仅支持两行汇总，请勿上传订单明细。');
   const {a,b,delta,change}=compareOrders(await file.text());
   const link=themes.find(k=>topics[k]?.[0]===b.cause);
   show([b.sku,b.market,b.channel,a.month+' → '+b.month,
    '总退货率变化 '+change.toFixed(2)+' 个百分点',
    b.cause+'退回 '+a.k+'/'+a.n+' → '+b.k+'/'+b.n+'，占订单比例变化 '+delta.toFixed(2)+' 个百分点',
    '按输入单价估算该原因退货成本 '+a.loss.toFixed(2)+' → '+b.loss.toFixed(2)+' '+b.currency,
    link?'同名场景待验证 · '+topics[link][1]:'未匹配到同名研究场景，请检查原因口径。','两期变化无法证明改动效果。'].join(' / '));
  }catch(error){show(error instanceof Error?error.message:'无法读取文件')}
 }
 const [data,set]=useState(['','','','']);
 const [same,confirm]=useState(false);
 const [segment,describe]=useState('');
 const values=data.map(Number);
 const valid=same&&!!segment.trim()&&data.every(v=>/^\d{1,10}$/.test(v))&&[0,2].every(i=>values[i]>0&&values[i+1]<=values[i]);
 const rates=[values[1]/values[0],values[3]/values[2]];
 return <div className="cb-orders">
  <h3>用自己的订单核对退货率</h3>
  <p>仅在当前页面计算。按下单期分组，同一订单多次退回只计一次。请勿输入个人信息。</p>
  <div><button type="button" onClick={()=>exportText(orderTemplate,'月度退货核查模板.csv')}>下载汇总模板</button>
   <label>本机读取 CSV <input type="file" accept=".csv" onChange={e=>{void read(e.target.files?.[0]);e.target.value=''}}/></label></div>
  <p>替换模板示例，核查原因填写上方研究中的场景名。也可在下方手动核算总退货率。</p>
  <input aria-label="核对范围" placeholder="市场、商品与两个下单期" value={segment} onChange={e=>describe(e.target.value)}/>
  <div>{['前期订单','其中已退','本期订单','其中已退'].map((v,i)=><label key={i}>{v}<input inputMode="numeric" value={data[i]} onChange={e=>set(data.map((n,j)=>j===i?e.target.value:n))}/></label>)}</div>
  <label><input type="checkbox" checked={same} onChange={e=>confirm(e.target.checked)}/> 同款、同市场、同渠道，两个退货窗口均已结束</label>
  {summary&&<p role="status">{same?summary:'确认两个退货窗口已结束后显示文件核查结果。'}</p>}
  {!summary&&<p role="status">{valid?segment+' · '+rates.map(r=>(r*100).toFixed(2)+'%').join(' → ')+'，变化 '+((rates[1]-rates[0])*100).toFixed(2)+' 个百分点。请再核对订单结构变化，不能据此认定具体原因。':'请补齐可比范围与整数订单数，退回订单不能多于订单总数。'}</p>}
 </div>;
}

export function ConsumerBoard({review:input,source,onOpen,archived=false}:{
 review:ConsumerReview;source:string;archived?:boolean;onOpen:(id:string,title:string,event:{saved?:string[]})=>void
}){
 const review=scopedConsumer(input);
 const view=readConsumer(review);
 const [mode,changeMode]=useState('target');
 const trace=review.trace;
 const patterns=(review.patterns??[]).filter(p=>view.primary.includes(p.kind));
 const comparison=review.comparison;
 const extra=view.primary.reduce((n,k)=>n+(review.additionalCounts?.[k]??0),0);
 const independent=patterns.filter(p=>p.remaining>0&&p.topic!=='other');
 const evidenceRoutes=[['target','问题相关'],['contrast','寻找相反经历'],['open','自由检索'],['clusters','新发现的词']];
 const [tab,setTab]=useState(0);
 const [filter,select]=useState('');
 const [job,setJob]=useState(0);
 const [limit,more]=useState(4);
 const [notes,record]=useState<Record<string,string>>({});
 const [status,mark]=useState<Record<string,string>>({});
 const [find,search]=useState('');
 const [orders,toggle]=useState(review.task==='rate');
 const [condition,pick]=useState('');
 const keyFor=(k:string)=>job+'-'+k;
 const groups=Object.entries(review.conditions??{}).map(([k,c])=>({k,c,total:view.primary.reduce((n,t)=>n+(c[t]??0),0)}))
 .sort((a,b)=>b.total-a.total||((b.c.failed??0)+(b.c.relapse??0))-((a.c.failed??0)+(a.c.relapse??0)));
 const entries=Object.entries(review.counts).sort(([a,n],[b,m])=>Number(view.primary.includes(b))-Number(view.primary.includes(a))||m-n);
 const max=Math.max(1,...entries.map(([,n])=>n));
 const relevant=review.examples.filter(e=>(!condition||condition===e.topic)&&(!filter||filter===e.kind)&&[e.product,e.quote,e.community,e.day,topics[e.topic]?.[0]].join(' ').toLowerCase().includes(find.toLowerCase().trim()));
 const checklist=[...new Set(relevant.map(e=>e.topic))];
 const getTitle=(e:Account)=>[actions[e.kind],e.product,e.day].filter(Boolean).join(' · ');
 const evidence=(e:Account)=>e.saved?.join('、')||e.ref.id;
 const signature=JSON.stringify([review.task,review.examples.map(e=>e.ref.id)]);
 const [message,notify]=useState('');
 async function restore(file?:File){
   if(!file)return;
   try{
     if(file.size>300000)throw Error();
     const saved=JSON.parse(await file.text());
     if(saved.signature!==signature)throw Error();
     const keys=jobs.flatMap((_,i)=>Object.keys(topics).map(k=>i+'-'+k));
     const clean=(values:Record<string,string>,isStatus=false)=>Object.fromEntries(keys.filter(k=>typeof values[k]==='string'&&(!isStatus||states.includes(values[k]))).map(k=>[k,values[k].slice(0,2000)]));
     const restored=clean(saved.notes);
     mark(clean(saved.status,true));record(restored);notify('已载入本次研究的复核进度');
   }catch{notify('请选择这次研究导出的进度文件。')}
 }
 function download(){
   exportText(['# '+source+' · '+jobs[job],view.headline,view.note,
    '以下为筛选后的代表材料，非订单统计。原始分析计数未随筛选改变。',
    ...checklist.flatMap(k=>['## '+topics[k][0]+' · '+(status[keyFor(k)]||states[0]),topics[k][job+1],notes[keyFor(k)]||'',
    ...relevant.filter(e=>e.topic===k).map(e=>'- '+getTitle(e)+' · '+evidence(e)+'\n  > '+e.quote.replace(/\s+/g,' ').replace(/[<>[\]]/g,' '))])
   ].join('\n\n'));
 }
 return <section className="consumer-board" aria-label="消费者经历与验证任务">
  <div className="cb-lead">
    <div><span className="cb-tag"><ScanSearch size={15}/> {source} / {view.title}</span>
    <h2>{view.headline}</h2>
    <p>{view.detail}</p>
    <div className="cb-scope">{review.posts.toLocaleString()} 篇主帖 · {review.comments.toLocaleString()} 条评论 · 合并 {review.merged} 条重复或同类记录</div></div>
    <aside><strong>判断边界</strong><p>{view.note}</p>
     <button type="button" onClick={()=>{if(tab===2)setTab(0);toggle(tab===2?false:!orders)}} aria-expanded={orders}>{tab===2?'订单核算在下方':orders?'收起订单核算':'核对订单退货率'} <ArrowUpRight size={14}/></button>
    </aside>
  </div>
  {review.population&&<div className="cb-population">
   <div><strong>评论独立抽样</strong><small>全库命中 {review.population.threads.toLocaleString()} 串 · 核查 {review.population.considered.toLocaleString()} 串</small></div>
   <div><strong>{review.population.eligible.toLocaleString()}</strong><small>可读评论</small></div>
   <div><strong>{review.population.read.toLocaleString()}</strong><small>分层读取</small></div>
   <div><strong>{review.comments.toLocaleString()}</strong><small>通过范围核对</small></div>
   <button type="button" disabled={archived||!review.population.ref} onClick={()=>onOpen(review.population!.ref!.id,'常规抽样未读到的评论',{})}>+{review.population.additional.toLocaleString()} 条<small>常规抽样未读到</small></button>
   <p>常规统计读取 {review.population.baseline.toLocaleString()} 条评论。这里从命中讨论中单独抽取商品提及、亲历、后续和背景，另有 {review.population.contextual} 条同串发言只作语境。两个样本不可相加。新增评论贡献 {extra} 条当前目标行为候选。</p>
  </div>}
  <nav className="cb-nav" aria-label="研究工作区">{['判断与依据','跨案例核查','执行与复盘'].map((name,i)=>
   <button type="button" key={name} aria-pressed={tab===i} onClick={()=>setTab(i)}><small>0{i+1}</small> {name}</button>)}</nav>
  {trace&&<details className="cb-method"><summary>分析过程 {trace.device} · {trace.densePassages??trace.reranked} 段语义分析 / {(trace.checked??0)+(trace.probes??0)} 项推理核查</summary>
   <p>{trace.version} · {trace.model} · 检索用时 {(trace.elapsedMs/1000).toFixed(1)} 秒</p>
   <p>可用片段 {trace.passages} → 稳定抽样 {trace.screened} → 精排 {trace.reranked}。{trace.reused?`复用 ${trace.reused} 个向量。`:""}{trace.fallback?'多语言模型不可用，已退回本地词面或静态向量检索。':''}</p>
   <p>英文推理 · {trace.inference??'未运行'} {trace.inferenceDevice}。只核对所引片段是否支持行为陈述，未核查的记录保留为候选。处理量包含正反假设。原始归档可能已筛选评论。</p>
  </details>}
  {tab===0&&view.plan&&view.lead&&<section className="cb-next">
   <div><small>本次建议核查</small><h3>{view.plan.target}</h3><p>{view.plan.evidence}</p></div>
   <div><small>下一步</small><strong>{view.plan.action}</strong><p>{view.plan.decision}</p></div>
   <div><button type="button" onClick={()=>onOpen(view.lead!.ref.id,'核对依据',view.lead!)}>查看依据 ↗</button>
   {view.counterpart&&<button type="button" onClick={()=>onOpen(view.counterpart!.ref.id,'不同结果',view.counterpart!)}>不同结果 ↗</button>}
   <button className="cb-export" type="button" onClick={()=>{setJob(review.task==='listing'?1:review.task==='repair'?2:0);select('');search('');pick(view.lead!.topic);setTab(2)}}>开始核查</button></div>
  </section>}
  {tab===0&&comparison&&<section className="cb-evidence">
    <div className="cb-row"><h3>换一批讨论，差异还在吗？</h3><small>对照单位 · 讨论串</small></div>
    <p>对比提及{(review.task==='opportunity'?['workaround','switch','need']:review.task==='returns'?['returned','exchange']:review.task==='repair'?['failed','relapse']:review.task==='buy'?['bought','paid']:view.primary).map(k=>actions[k]).join('、')}的讨论和未识别到这些行为的讨论。先发现候选词，再用另一批讨论复核，剔除了 {comparison.removed} 串作者重叠的材料。</p>
    {comparison.factors.map(f=><article className="cb-factor" key={f.term}>
      <div><strong>{f.term}</strong><small>两批中均更常伴随目标行为出现</small></div>
      {[2,3].map(i=><div key={i}><span>{i===2?'行为组':'对照组'} {f.counts[i]} / {comparison.totals[i]} 串</span>
       <i><b style={{width:100*f.counts[i]/comparison.totals[i]+'%'}}/></i></div>)}
      <button type="button" onClick={()=>onOpen(archived?f.example.id:f.ref.id,f.term,f)}>核查差异 ↗</button></article>)}
    <small>{comparison.factors.length?'展示复核组中的提及比例。差异只用来提出假设，可能由品牌、社区或时间差异引起。':comparison.tested?'没有候选词在另一批讨论中重复出现相同方向的差异，暂不建议据此做产品改动。':'两组可比材料不足，暂不判断哪些表达更常与该行为一起出现。'}</small>
   </section>}
  {tab===0&&patterns.length>0&&<div className="cb-evidence"><div className="cb-row"><h3>去掉最大来源，线索还在吗？</h3><small>按讨论串去重 · 每行单独移除最大分组</small></div>
    <p>{independent.length?independent.slice(0,3).map(p=>topics[p.topic][0]).join('、')+'在其他分组仍有记录，值得优先复核。':'暂时缺少跨分组支持。先补充独立材料，避免把单一来源的体验推广到整个市场。'}</p>
    <div className="cb-patterns">{patterns.slice(0,5).map(p=><button key={p.kind+p.topic} type="button" onClick={()=>{
      pick(p.topic);select(p.kind);search('');more(4);
      if(!archived)onOpen(p.ref.id,topics[p.topic][0]+' · '+actions[p.kind],{})
    }}><strong>{topics[p.topic][0]}<small>{actions[p.kind]}</small></strong>
    <i><em style={{width:100*p.threads/Math.max(1,...patterns.map(x=>x.threads))+'%'}}><b style={{width:100*p.remaining/Math.max(p.threads,1)+'%'}}/></em></i>
    <span>{p.threads} 串 → 剩 {p.remaining} 串</span>
    <small>{p.authors} 个作者标识 · {p.months} 个月 · {p.explicit} 条原因表述</small></button>)}</div>
    <small>浅色为原始范围，深色为移除后保留的讨论。仅对候选记录做来源敏感性检查，已排除模型标记冲突的记录。</small>
  </div>}
  {tab===1&&<div className="cb-work">
   <h3>独立检索 · 原结论可能遗漏了什么</h3>
   <div className="cb-tabs">{evidenceRoutes.map(([k,v])=><button type="button" key={k} aria-pressed={mode===k} onClick={()=>changeMode(k)}>{v}</button>)}</div>
   <p>{mode==='clusters'?'在语义相近的独立讨论中发现共同词，再回扫有效样本。数量表示提及该词的讨论串。':'这些是单独检索的候选片段。只有同款、相近条件下出现不同结果，才可能构成反例。'}</p>
   {(mode==='clusters'?trace?.clusters:trace?.matches.filter(m=>m.route===mode))?.map(m=><article key={m.ref.id} className="cb-match">
    <strong>{'term' in m?m.term+' · '+m.threads+' 串':m.day+' '+(m.opposite==='support'?'相反陈述有支持，需核对场景':m.check?verification[m.check]:'待核查')}</strong>
    <blockquote>{m.quote}</blockquote>
    <button type="button" onClick={()=>onOpen('example' in m?m.example.id:m.ref.id,'核对摘录',m)}>核对原文 <ArrowUpRight size={14}/></button>
    {!archived&&'term' in m&&<button type="button" onClick={()=>onOpen(m.ref.id,m.term,m)}>检查全部提及</button>}</article>)}
   {!(mode==='clusters'?trace?.clusters.length:trace?.matches.some(m=>m.route===mode))&&<p>没有可展示的独立材料，不能据此判断不存在反例。</p>}
  </div>}
  <div hidden={!orders&&tab!==2}><Orders themes={groups.map(g=>g.k)}/></div>
  {tab===0&&groups.length>0&&<div className="cb-compare"><div className="cb-row">
   <h3>哪些场景值得复查</h3><small>全样本 · 同一经历可含多种行为</small></div>
   <p>选择场景查看摘录与任务。有效、无效和复发可能来自不同人、不同处理方法，不能据此比较成功率。</p>
   <div className="cb-strip">{groups.map(({k,c,total})=><button key={k} type="button" aria-pressed={condition===k}
     onClick={()=>{pick(condition===k?'':k);select('');search('');more(4)}}>
     <strong>{topics[k]?.[0]} {total>0?total+' 条相关行为':'补充线索'}</strong>
     <span>{Object.entries(c).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([a,n])=>actions[a]+' '+n).join(' · ')}</span>
     <small>有效 {c.helped??0} 无效 {c.failed??0} 复发 {c.relapse??0}</small>
   </button>)}</div>
   {condition&&<p><b>{topics[condition][0]} </b>{topics[condition][1]}。{topics[condition][3]}。</p>}
  </div>}
  {tab===0&&<div className="cb-body">
    <aside><h3>行为线索 <small>记录数</small></h3>
     {entries.map(([key,n])=><button type="button" key={key} className="cb-bar" aria-pressed={filter===key} onClick={()=>{select(filter===key?'':key);more(4)}}>
      <span>{actions[key]??key}</span><b>{n}</b><i><em style={{width:Math.max(1,n/max*100)+'%'}}/></i></button>)}
     <p>每篇每类至多记一次。同串同作者相同商品、主题与行为合并。线索来自规则抽取，不能视为已核实买家数。</p>
     {!review.comments&&<p>本次未分析评论，可能遗漏后续结果。请在研究条件中开启历史评论。</p>}
    </aside>
    <div className="cb-cases"><div className="cb-row"><h3>{filter?actions[filter]:'代表经历'} <small>{relevant.length} 条</small></h3>
     <input aria-label="筛选代表经历" type="search" placeholder="型号、场景、月份…" value={find} onChange={e=>search(e.target.value)}/></div>
     {!relevant.length&&<p>没有对应的代表摘录。请调整筛选或核查原始资料。</p>}
     {relevant.slice(0,limit).map(e=><article key={e.ref.id}>
       <div className="cb-row"><strong>{e.product||'型号待核'} <small>{topics[e.topic]?.[0]}</small></strong><span>{actions[e.kind]}</span></div>
       <blockquote>{e.quote}</blockquote>
       {e.cause&&<p><b>当事人给出的原因片段</b> {e.cause}</p>}
       <p>{e.check?verification[e.check]:'规则候选，尚未通过语义核验'}</p>
       <div className="cb-meta">{[e.additional?'独立抽样补入':'',e.day,e.community,roles[e.role],e.duration,e.money].filter(Boolean).join(' · ')}
       <button type="button" onClick={()=>onOpen(e.ref.id,getTitle(e),e)}>核对原文 <ArrowUpRight size={13}/></button></div>
       {!!e.stages.length&&<p>同作者发言顺序 · {e.journey?.map(j=>[j.day,j.product,actions[j.kind]].filter(Boolean).join(' ')).join(' → ')||e.stages.map(s=>actions[s]).join('、')}。可能涉及不同产品，发言时间不等于发生时间。
       {!archived&&e.context&&<button type="button" onClick={()=>onOpen(e.context!.id,'同串发言',e)}>查看同串发言</button>}</p>}
     </article>)}
     {limit<relevant.length&&<button type="button" onClick={()=>more(limit+6)}>再看 {Math.min(6,relevant.length-limit)} 条经历</button>}
     {(filter||find||condition)&&<button type="button" onClick={()=>{search('');select('');pick('')}}>清除筛选</button>}
    </div>
  </div>}
  {tab===2&&(!checklist.length?<div className="cb-work">当前筛选缺少可执行案例。<button type="button" onClick={()=>{select("");pick("");search("");setTab(0)}}>回到全部依据</button></div>:null)}
  {tab===2&&!!checklist.length&&<div className="cb-work"><div className="cb-row">
    <h3><ClipboardList size={17}/> 把线索转为任务</h3>
    <button className="cb-export" type="button" onClick={download}><Download size={14}/> 导出清单</button></div>
    <div className="cb-tabs">{jobs.map((name,i)=><button key={name} type="button" aria-pressed={i===job} onClick={()=>setJob(i)}>{name}</button>)}</div>
    <p>按当前代表经历生成，供验证使用。离开前请保存进度，下次可载入同一研究。</p>
    <div className="cb-tabs"><button type="button" onClick={()=>exportText(JSON.stringify({signature,notes,status}),'研究进度.json')}>保存全部进度</button>
    <label>载入进度 <input type="file" accept=".json" onChange={e=>{void restore(e.target.files?.[0]);e.target.value=''}}/></label><span role="status">{message}</span></div>
    {checklist.map(k=><div key={k} className="cb-task">
      <strong><CheckCheck size={15}/>{topics[k][0]}</strong><div>{topics[k][job+1]}<small>依据 · {relevant.filter(e=>e.topic===k).map(e=>e.product||e.day||roles[e.role]).slice(0,3).join('、')}</small></div>
      <select aria-label={topics[k][0]+'进度'} value={status[keyFor(k)]||states[0]} onChange={e=>mark({...status,[keyFor(k)]:e.target.value})}>{states.map(v=><option key={v}>{v}</option>)}</select>
      <input maxLength={2000} placeholder="复核结果或待补材料" aria-label={topics[k][0]+'复核结果'} value={notes[keyFor(k)]||''} onChange={e=>record({...notes,[keyFor(k)]:e.target.value})}/>
    </div>)}
  </div>}
 </section>
}
