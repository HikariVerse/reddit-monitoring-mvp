/** A source item can describe several attempts. Never sum the rows into a success rate. */
type Row = Record<string,unknown>;
const names:Record<string,[string,string]>={
  question:['咨询','Question'], unknown:['结果未明','Outcome unknown'], mixed:['结果反复或并存','Mixed outcome'],
  unresolved:['尝试后仍有障碍','Issue persists'], resolved:['自述已解决','Reported resolved'],
};
export function resolutionGroup(row:Row,lang:'zh'|'en'='zh') {
  const zh=lang==='zh';
  const status=names[String(row.status)]?.[zh?0:1] ?? '—';
  const label=[row.issue,row.method,status].filter(Boolean).join(' · ');
  const cost=typeof row.cost_example==='string' ? row.cost_example : '—';
  const known=Number(row.known_threads);
  const dates=Number(row.dated_threads);
  const repeat=row.repeated===true && dates>=2 && dates<=known && known<=Number(row.documents);
  const period=[...new Set([row.first_day,row.last_day].filter(Boolean))].join(' – ');
  const observation=repeat ? (zh?'跨串相隔至少 7 天':'Distinct threads ≥7 days apart')
    : (zh?'未确认跨周复现':'No confirmed weekly recurrence');
  return {label,cost,repeat,observation,period:period || '—'};
}
