import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { liveFetch } from '../../api/client'
import { formatApiError } from '../../api/hooks'
import { useI18n } from '../../i18n/translations'
import './model-budget.css'

type Usage={settled:number;pending:number;unknown:number;unknownCalls:number;pendingCalls:number}
type Budget=Usage&{day:string;resetsAt:string;limit:number;remaining:number;usage:(Usage&{purpose:string;calls:number})[]}

export function ModelBudget() {
  const {t}=useI18n()
  const budget=useQuery<Budget>({
    queryKey:['shared-model-budget'],retry:false,staleTime:10000,
    queryFn:({signal})=>liveFetch<Budget>('/reports/llm/budget',{signal,cache:'no-store'}),
    refetchInterval:q=>q.state.data?.pendingCalls?10000:false,
  })
  const b=budget.data
  const names:Record<string,string>={
    report:t('Reports','报告生成'),assistant:t('Assistant','助手'),terms:t('Search terms','检索扩词'),
    evidence:t('Evidence','证据摘要'),probe:t('Connection tests','连接测试'),legacy:t('Before upgrade','升级前已知报告用量'),
  }
  const format=(n:number)=>n.toLocaleString()
  return <section className="model-budget">
    <div>
      <h3>{t('Shared daily model budget','每日共享模型预算')}</h3>
      <button type="button" className="ds-btn ds-btn--ghost" aria-label={t('Refresh usage','刷新模型用量')} disabled={budget.isFetching} onClick={()=>void budget.refetch()}><RefreshCw size={14}/></button>
    </div>
    {budget.error?<p role="alert">{formatApiError(budget.error)}</p>:!b?<p role="status">{t('Checking available tokens…','正在核对可用额度…')}</p>:<>
      <div className="budget-numbers">
        <span>{t('Available','可用')} <b>{format(b.remaining)}</b> / {format(b.limit)} tokens</span>
        <span>{t('Resets','重置时间')} {new Date(b.resetsAt).toLocaleString()}</span>
      </div>
      <div className="budget-bar" aria-hidden="true">
        {(['settled','pending','unknown'] as const).map(key=><i key={key} className={'budget-'+key} style={{width:100*b[key]/b.limit+'%'}}/>)}
      </div>
      <ul>
        <li><i className="budget-settled"/>{t('Settled','已结算')} {format(b.settled)}</li>
        <li><i className="budget-pending"/>{t('In progress','请求预留')} {format(b.pending)}</li>
        <li><i className="budget-unknown"/>{t('Unconfirmed','待核实占用')} {format(b.unknown)}</li>
      </ul>
      {b.unknownCalls>0&&<p role="status">{t(`${b.unknownCalls} calls have no complete usage receipt. Their holds remain until reset. Check with the provider before retrying.`,`${b.unknownCalls} 次调用未返回完整用量。预留值会占用当天预算，请核对服务商记录后再决定是否重试。`)}</p>}
      <details><summary>{t('Usage by feature and accounting rules','查看各功能用量与计算规则')}</summary>
        {b.usage.length>0&&<table>
          <thead><tr><th>{t('Feature','功能')}</th><th>{t('Settled','已结算')}</th><th>{t('Reserved','预留')}</th><th>{t('Unconfirmed','待核实')}</th></tr></thead>
          <tbody>{b.usage.map(row=><tr key={row.purpose}><td>{names[row.purpose]??row.purpose}</td><td>{format(row.settled)}</td><td>{format(row.pending)}</td><td>{format(row.unknown)}</td></tr>)}</tbody>
        </table>}
        <p>{t('All servers sharing this database reserve input and maximum output before each request. Only complete provider receipts count as settled. The budget resets at 00:00 UTC. This is a token limit, not an invoice.',
        '共用这个数据库的服务会在请求前按输入字节及最大输出预留额度，收到完整回执后按实际 token 数结算。每天 UTC 零点重置，费用以服务商账单为准。')}</p>
      </details>
    </>}
  </section>
}
