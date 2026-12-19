// One ordered set of cells for the interactive study, report reader and offline export.
export type AtlasRecord=Record<string,any>
type Row=AtlasRecord
export const atlasNames:Record<string,string>={compare:'同条件对比',paths:'行为与结果',needs:'场景需求',opportunities:'验证机会',stances:'观点交锋',timeline:'发言时间',network:'属性关系',segments:'社区切片',signals:'少数信号',audit:'证据构成'}
export function atlasLabel(r:Row){
 if(r.sides)return r.sides.map((s:Row)=>s.object).join(' / ')+' · '+r.scene+' · '+r.theme
 if(r.action)return [r.trigger,r.action,r.outcome].join(' → ')
 if(r.left)return r.left+' ↔ '+r.right
 return [r.object,r.scene,r.theme,r.bucket,r.mode,r.kind].filter(Boolean).join(' · ')
}
export function atlasCharts(part:Row,save:(r:Row)=>string[]=()=>[],limit=24){
 const op=part.operator,rows:Row[]=part.rows.slice(0,limit)
 if(!rows.length)return []
 const title=atlasNames[op],id='atlas_'+op
 const base={unit:'讨论串',denominator:'筛选范围内 '+part.denominator+' 个去重讨论串，组间可重合'}
 const points=(subset:Row[])=>subset.map(r=>({...r.point,label:atlasLabel(r),savedEvidenceIds:save(r)}))
 const charts:any[]=[]
 function table(name:string,subset:Row[],columns:string[],cells:(r:Row)=>Array<string|number>){
   if(subset.length)charts.push({...base,id:id+'_'+charts.length,title:name,kind:'table',series:[],xLabels:[],pointEvidence:points(subset),table:{columns,rows:subset.map(cells)}})
 }
 const matrix=rows.filter(r=>op!=='compare'||r.scene==='全部条件')
 const x=(r:Row)=>String(r.bucket||(op==='compare'?r.object:r.scene)||'')
 const xs=[...new Set(matrix.map(x))].slice(0,8),ys=[...new Set<string>(matrix.map(r=>r.theme))].slice(0,8)
 if(op==='timeline')xs.sort()
 const selected=matrix.filter(r=>xs.includes(x(r))&&ys.includes(r.theme))
 if(['compare','needs','timeline','segments'].includes(op)&&xs.length>1&&ys.length>1){
   charts.push({...base,id,title,kind:'heatmap',series:[],xLabels:[],pointEvidence:points(selected),
    heatmap:{xLabels:xs,yLabels:ys,values:selected.map(r=>[xs.indexOf(x(r)),ys.indexOf(r.theme),r.n])}})
 }else if(rows.length>1&&!['paths','network'].includes(op)){
   const block=rows.slice(0,8),p=points(block)
   charts.push({...base,id,title,kind:'horizontal_bar',xLabels:block.map(atlasLabel),pointEvidence:p,
     series:[{name:'涉及讨论串',data:block.map(r=>r.n),pointEvidence:p}]})
 }
 table('共同讨论中的对照',(part.pairs||[]).slice(0,limit),['对照条件','共同串','同条发言'],r=>[atlasLabel(r),r.n,r.sameSource])
 if(op==='opportunities')table('验证顺序与边界',rows,['属性','亲历摩擦串','已行动串','社区','正向对照串'],r=>[atlasLabel(r),r.n,r.acted,r.communities,r.counterN])
 else if(op==='audit')table('证据来源与强度',rows,['表达类型','讨论串','发言','条目'],r=>[r.mode,r.n,r.point.total,r.claims??r.refs.length])
 else if(op==='paths')table('同条发言内的行动路径',rows,['条件','行动','结果','讨论串','发言'],r=>[r.trigger,r.action,r.outcome,r.n,r.point.total])
 else if(op==='network')table('同一事实里的关联',rows,['起点','关联项','讨论串','发言'],r=>[r.left,r.right,r.n,r.point.total])
 else table('分组核对',rows,['条件','讨论串','组内分母','发言','亲历','行动','支持','质疑'],r=>[atlasLabel(r),r.n,r.base??part.denominator,r.point.total,r.first,r.acted,r.pro,r.con])
 return charts
}
