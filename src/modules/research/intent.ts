// No remote call while drafting or previewing a research plan.
export function inferIntent(question:string,topic?:string,aliases:string[]=[]){
 const chunks=question.normalize('NFKC').match(/[a-z0-9][a-z0-9.+-]*(?: +[a-z0-9][a-z0-9.+-]*)*/ig)??[]
 const targets=chunks.flatMap(x=>x.split(/\s+(?:versus|vs\.?|or|and|compared to|from|to)\s+/i))
  .map(x=>x.replace(/^(?:(?:do|did|will|are|is|how|why|users?|people|what|which|compare|the|for|does|a|an) +)+/i,'').replace(/[.]+$/,'').trim())
  .filter(x=>/[a-z]/i.test(x)&&x.length>=2&&!/^(vs|or|and|for|of|with|the|to|how|why|compare)$/i.test(x))
 const terms=Array.from(new Set([...(topic?.trim()?[topic.trim()]:targets),...aliases].map(x=>x.trim()).filter(Boolean))).slice(0,12)
 const intent=/竞品|比较|两款|哪个|各自|条件会改变|对比|换到|相比|迁移|替换|\b(vs|compare|versus|switch)\b/i.test(question)?'竞品对比':
  /舆情|分歧|集体|争议|观点|态度|口碑|涨价|抵制|sentiment|controvers/i.test(question)?'舆情分析':
  /选品|打样|采购|改款|买单|上架|设计|试产|复购|product design/i.test(question)?'选品决策':'市场研究'
 const anchors=[...new Set(targets.flatMap(t=>t.match(/\b(?=[a-z\d-]{7,}\b)(?=[a-z\d-]*[a-z])(?=[a-z\d-]*\d)[a-z\d-]+\b/ig)??[]))]
 return {terms,intent,anchors,template:intent==='舆情分析'?'social':intent==='市场研究'?'industry':'commerce'}
}
