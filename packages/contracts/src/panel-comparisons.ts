type Row = Record<string, unknown>;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const count = (value: unknown): value is number => finite(value) && value >= 0 && Number.isInteger(value);
const ref = (r: Row) => {
  const e = r.evidence_ref as { id?:string; member_count?:number } | undefined;
  return r.documents && e?.id && e.member_count === r.documents ? e.id : undefined;
};

/** Cluster membership and matching the representative phrase are two different populations. */
export function topicExpressions(topics:Row[]) {
  return topics.flatMap(topic=>{
    const row=topic.naming as Row|undefined;
    if(!row || !['distinct','recurring'].includes(String(row.status)) ||
      typeof row.phrase!=='string' || !row.phrase.trim() ||
      !count(row.documents) || row.documents<2 || !count(topic.documents) || row.documents>topic.documents) return [];
    const id=ref(row);
    if(typeof id!=='string' || !id)return [];
    return [{phrase:row.phrase, documents:row.documents, group:topic.documents, distinct:row.status==='distinct',
      threads:count(row.threads)?row.threads:0, evidence_ref:{...(row.evidence_ref as Row), id, member_count:row.documents}}];
  }).sort((a,b)=>Number(b.distinct)-Number(a.distinct) || b.documents-a.documents || b.threads-a.threads);
}

// One coverage stratum per comparison. Partial days describe the observed sample only.
export function topicContributions(days:Row[], cells:Row[], topics:Row[], coverage:'complete'|'partial'='complete') {
  const names = new Map(topics.map(t=>[String(t.topic_id),String(t.name || t.topic_id)]));
  if (!names.size || names.size !== topics.length) return [];
  const buckets = new Map<string,Map<string,Row>>();
  const invalid = new Set<string>();
  for (const cell of cells) {
    const day=String(cell.date), key=String(cell.topic_id);
    const group=buckets.get(day) ?? new Map<string,Row>();
    if (!names.has(key) || group.has(key) || !count(cell.documents) || cell.collection!==coverage) invalid.add(day);
    group.set(key,cell);
    buckets.set(day,group);
  }
  const seen=new Set<string>();
  for(const day of days){
    const key=String(day.date);
    if(seen.has(key))invalid.add(key);
    seen.add(key);
  }
  const valid = days.filter(d=>{
    const key=String(d.date), group=buckets.get(key);
    return !invalid.has(key) && group?.size===names.size && count(d.documents) &&
      (coverage==='complete'||d.documents>0) && (!d.collection || d.collection===coverage) &&
      [...group.values()].reduce((sum,c)=>sum+Number(c.documents),0)===d.documents;
  }).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const pairs = valid.slice(1).map((day,i)=>({day,prev:valid[i],delta:Number(day.documents)-Number(valid[i].documents)}))
    .filter(p=>Date.parse(String(p.day.date))-Date.parse(String(p.prev.date))===86400000 && p.delta)
    .sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  const peak=pairs[0];
  if (!peak) return [];
  const from=String(peak.prev.date),to=String(peak.day.date);
  return [...names].map(([key,name])=>{
    const a=buckets.get(from)!.get(key)!,b=buckets.get(to)!.get(key)!;
    const before=Number(a.documents),after=Number(b.documents);
    return {key,name,from,to,coverage,before,after,delta:after-before,previousId:ref(a),currentId:ref(b)};
  }).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
}


// SR04 is already ranked by the engine. Old snapshots without weights expose frequency only.
export function rankedTerms<T extends Row>(rows:T[]):T[] {
  if (rows.some(row=>finite(row.weight ?? row.tfidf ?? row.score))) return rows;
  const size = (row:T)=>Number(row.documents ?? row.df ?? row.count ?? 0);
  return [...rows].sort((a,b)=>size(b)-size(a));
}

// Rolling statistics are meaningful only after uninterrupted complete coverage.
// Retain observed volumes, but suppress residual scores from incomplete snapshots.
export function observedAlerts<T extends Row>(rows:T[],data:Row={}) {
  const minHistory=finite(data.min_history_days)?Math.max(7,data.min_history_days):7;
  const marked=new Set((Array.isArray(data.anomalies)?data.anomalies:[]).map(row=>row.date));
  let run=0, previous=NaN, eligible=0;
  const days=rows.map(row=>{
    const date=Date.parse(String(row.date));
    if(date-previous!==86400000)run=0;
    previous=date;
    const complete=row.collection==='complete' && count(row.documents);
    const valid=complete && run>=minHistory && count(row.observed_history_days) &&
      row.observed_history_days>=minHistory && row.observed_history_days<=run && finite(row.baseline) && finite(row.z);
    run=complete?run+1:0;
    if(valid)eligible++;
    return valid?row:{...row,baseline:null,z:null,alert:null,history_evidence:undefined};
  });
  const anomalies=days.filter((r):r is T & {z:number}=>finite(r.z) && (marked.has(r.date) || r.alert===1 || r.alert===-1 || r.is_anomaly===true));
  return {days,anomalies,eligible};
}

// The reading, analysis chart and report use the same demand labels.
export const demandZh: Record<string, string> = {
  recommendation_request: "求推荐",
  purchase_inquiry: "咨询购买渠道",
  alternative_search: "找替代/平替",
  feature_request: "功能诉求",
  unmet_need: "未满足需求",
  partial_solution: "部分满足/仍有缺口",
  solution_search: "求解决方案",
  explicit_need: "明确需求",
  bundled_need: "组合需求",
  workaround: "绕行替代方案",
  solution_dissatisfied: "对现有方案不满",
  solution_satisfied: "对现有方案满意",
  solution_mentioned: "提及现有方案",
  solution_recommended: "推荐现有方案",
};
