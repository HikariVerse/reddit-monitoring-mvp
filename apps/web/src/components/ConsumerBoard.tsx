import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Calculator,
  CheckCheck,
  ChevronDown,
  ClipboardList,
  Download,
  Info,
  ScanSearch,
  ShieldCheck,
} from 'lucide-react';
import { actions, readConsumer, scopedConsumer, topics, type ConsumerReview } from '../../../../packages/contracts/src/consumer';
import { compareOrders, orderTemplate } from '../../../../packages/contracts/src/order-check';
import { Button } from './ui/button';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from './ui/drawer';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import './consumer-board.css';

type Account = ConsumerReview['examples'][number];
const verification = { conflict: '推理与规则冲突', support: '模型支持行为陈述', uncertain: '模型无法确认' };
const roles: Record<string, string> = { op: '楼主补充', post: '主帖', reply: '其他人回复', unknown: '评论' };
const jobs = ['产品验收', '详情页核对', '售后排查'];
const states = ['待复核', '已安排', '已复现', '未复现', '不适用'];

function exportText(text: string, filename = '消费者研究-验证清单.md') {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function hashSignature(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function OrdersCalculator({ themes }: { themes: string[] }) {
  const [summary, show] = useState('');
  async function read(file?: File) {
    if (!file) return;
    try {
      if (file.size > 12000) throw Error('仅支持两行汇总，请勿上传订单明细。');
      const { a, b, delta, change } = compareOrders(await file.text());
      const link = themes.find((k) => topics[k]?.[0] === b.cause);
      show(
        [
          b.sku,
          b.market,
          b.channel,
          a.month + ' → ' + b.month,
          '总退货率变化 ' + change.toFixed(2) + ' 个百分点',
          b.cause + '退回 ' + a.k + '/' + a.n + ' → ' + b.k + '/' + b.n + '，占订单比例变化 ' + delta.toFixed(2) + ' 个百分点',
          '按输入单价估算该原因退货成本 ' + a.loss.toFixed(2) + ' → ' + b.loss.toFixed(2) + ' ' + b.currency,
          link ? '同名场景待验证 · ' + topics[link][1] : '未匹配到同名研究场景，请检查原因口径。',
          '两期变化无法证明改动效果。',
        ].join(' / '),
      );
    } catch (error) {
      show(error instanceof Error ? error.message : '无法读取文件');
    }
  }
  const [data, set] = useState(['', '', '', '']);
  const [same, confirm] = useState(false);
  const [segment, describe] = useState('');
  const values = data.map(Number);
  const valid =
    same &&
    !!segment.trim() &&
    data.every((v) => /^\d{1,10}$/.test(v)) &&
    [0, 2].every((i) => values[i] > 0 && values[i + 1] <= values[i]);
  const rates = [values[1] / values[0], values[3] / values[2]];
  return (
    <div className="cb-orders">
      <p>仅在当前浏览器本地计算，不上传服务器。按下单期分组，同一订单多次退回只计一次。</p>
      <div className="cb-orders-actions">
        <Button type="button" size="xs" variant="outline" onClick={() => exportText(orderTemplate, '月度退货核查模板.csv')}>
          <Download size={12} />
          下载汇总模板 (CSV)
        </Button>
        <label className="cb-file-btn">
          <span>本机读取 CSV</span>
          <input
            type="file"
            accept=".csv"
            onChange={(e) => {
              void read(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      <p>替换模板示例，核查原因填写上方研究中的场景名；也可在下方手动核算两期总退货率。</p>
      <input
        className="wb-input"
        aria-label="核对范围"
        placeholder="市场、商品与两个下单期（如 北美 · X40 · 9月 vs 10月）"
        value={segment}
        onChange={(e) => describe(e.target.value)}
      />
      <div className="cb-orders-grid">
        {['前期订单', '其中已退', '本期订单', '其中已退'].map((v, i) => (
          <label key={v + i}>
            <span>{v}</span>
            <input
              className="wb-input"
              inputMode="numeric"
              value={data[i]}
              onChange={(e) => set(data.map((n, j) => (j === i ? e.target.value : n)))}
            />
          </label>
        ))}
      </div>
      <label className="cb-orders-check">
        <input type="checkbox" checked={same} onChange={(e) => confirm(e.target.checked)} />
        <span>确认同款、同市场、同渠道，且两个退货窗口均已结束</span>
      </label>
      {summary && <p role="status" className="cb-orders-result">{same ? summary : '确认两个退货窗口已结束后显示文件核查结果。'}</p>}
      {!summary && (
        <p role="status" className="cb-orders-result">
          {valid
            ? `${segment} · ${rates.map((r) => (r * 100).toFixed(2) + '%').join(' → ')}，变化 ${((rates[1] - rates[0]) * 100).toFixed(2)} 个百分点。请结合订单结构复核，不能仅凭比率认定单一原因。`
            : '请补齐可比范围与整数订单数（退回订单不能多于订单总数）。'}
        </p>
      )}
    </div>
  );
}

export function ConsumerBoard({
  review: input,
  source,
  onOpen,
  archived = false,
}: {
  review: ConsumerReview;
  source: string;
  archived?: boolean;
  onOpen: (id: string, title: string, event: { saved?: string[] }) => void;
}) {
  const review = scopedConsumer(input);
  const view = readConsumer(review);
  const [mode, changeMode] = useState('target');
  const trace = review.trace;
  const patterns = (review.patterns ?? []).filter((p) => view.primary.includes(p.kind));
  const comparison = review.comparison;
  const extra = view.primary.reduce((n, k) => n + (review.additionalCounts?.[k] ?? 0), 0);
  const independent = patterns.filter((p) => p.remaining > 0 && p.topic !== 'other');
  const evidenceRoutes = [
    ['target', '问题相关'],
    ['contrast', '寻找相反经历'],
    ['open', '自由检索'],
    ['clusters', '新发现的词'],
  ];
  const [tab, setTab] = useState(0);
  const [filter, select] = useState('');
  const [job, setJob] = useState(0);
  const [limit, more] = useState(4);
  const [find, search] = useState('');
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [robustnessOpen, setRobustnessOpen] = useState(false);
  const [condition, pick] = useState('');

  const signature = JSON.stringify([review.task, review.examples.map((e) => e.ref.id)]);
  const storageKey = `siftline.consumer-checklist:${hashSignature(signature)}`;

  const [notes, record] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as { notes?: Record<string, string> };
      return parsed.notes && typeof parsed.notes === 'object' ? parsed.notes : {};
    } catch {
      return {};
    }
  });
  const [status, mark] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as { status?: Record<string, string> };
      return parsed.status && typeof parsed.status === 'object' ? parsed.status : {};
    } catch {
      return {};
    }
  });
  const [message, notify] = useState('');

  useEffect(() => {
    try {
      if (Object.keys(notes).length > 0 || Object.keys(status).length > 0) {
        localStorage.setItem(storageKey, JSON.stringify({ signature, notes, status }));
      }
    } catch {
      // ignore quota/private mode errors
    }
  }, [storageKey, signature, notes, status]);

  const keyFor = (k: string) => job + '-' + k;
  const groups = Object.entries(review.conditions ?? {})
    .map(([k, c]) => ({ k, c, total: view.primary.reduce((n, t) => n + (c[t] ?? 0), 0) }))
    .sort((a, b) => b.total - a.total || ((b.c.failed ?? 0) + (b.c.relapse ?? 0)) - ((a.c.failed ?? 0) + (a.c.relapse ?? 0)));
  const entries = Object.entries(review.counts).sort(
    ([a, n], [b, m]) => Number(view.primary.includes(b)) - Number(view.primary.includes(a)) || m - n,
  );
  const max = Math.max(1, ...entries.map(([, n]) => n));
  const relevant = review.examples.filter(
    (e) =>
      (!condition || condition === e.topic) &&
      (!filter || filter === e.kind) &&
      [e.product, e.quote, e.community, e.day, topics[e.topic]?.[0]]
        .join(' ')
        .toLowerCase()
        .includes(find.toLowerCase().trim()),
  );
  const checklist = [...new Set(relevant.map((e) => e.topic))];
  const getTitle = (e: Account) => [actions[e.kind], e.product, e.day].filter(Boolean).join(' · ');
  const evidence = (e: Account) => e.saved?.join('、') || e.ref.id;

  async function restore(file?: File) {
    if (!file) return;
    try {
      if (file.size > 300000) throw Error();
      const saved = JSON.parse(await file.text());
      if (saved.signature !== signature) throw Error();
      const keys = jobs.flatMap((_, i) => Object.keys(topics).map((k) => i + '-' + k));
      const clean = (values: Record<string, string>, isStatus = false) =>
        Object.fromEntries(
          keys
            .filter((k) => typeof values[k] === 'string' && (!isStatus || states.includes(values[k])))
            .map((k) => [k, values[k].slice(0, 2000)]),
        );
      mark(clean(saved.status, true));
      record(clean(saved.notes));
      notify('已从文件恢复复核进度并自动同步本机');
    } catch {
      notify('请选择本次研究导出的进度文件。');
    }
  }

  function download() {
    exportText(
      [
        '# ' + source + ' · ' + jobs[job],
        view.headline,
        view.note,
        '以下为筛选后的代表材料，非订单统计。原始分析计数未随筛选改变。',
        ...checklist.flatMap((k) => [
          '## ' + topics[k][0] + ' · ' + (status[keyFor(k)] || states[0]),
          topics[k][job + 1],
          notes[keyFor(k)] || '',
          ...relevant
            .filter((e) => e.topic === k)
            .map((e) => '- ' + getTitle(e) + ' · ' + evidence(e) + '\n  > ' + e.quote.replace(/\s+/g, ' ').replace(/[<>[\]]/g, ' ')),
        ]),
      ].join('\n\n'),
    );
  }

  const hasRobustness = Boolean(review.population || comparison || patterns.length > 0 || trace);

  return (
    <section className="consumer-board" aria-label="消费者经历与验证任务">
      {/* 1. Editorial Light Header (fully synced with tokens.css & ThemeStudio 7 skins) */}
      <div className="cb-lead">
        <div className="cb-lead-main">
          <span className="cb-tag">
            <ScanSearch size={14} /> {source} · {view.title}
          </span>
          <h2>{view.headline}</h2>
          <p>{view.detail}</p>
          <div className="cb-scope">
            {review.posts.toLocaleString()} 篇主帖 · {review.comments.toLocaleString()} 条评论 · 合并 {review.merged} 条重复或同类记录
            {!review.comments && ' · 未含历史评论'}
          </div>
        </div>
        <div className="cb-lead-tools">
          <Popover>
            <PopoverTrigger
              render={<Button type="button" size="xs" variant="ghost" aria-label="统计口径与判断边界" />}
            >
              <Info size={13} />
              <span>口径与边界</span>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-96 max-w-[92vw] space-y-2 text-xs">
              <div className="font-semibold text-foreground">统计口径与判断边界</div>
              <p className="m-0 leading-relaxed text-muted-foreground">{view.note}</p>
              <ul className="m-0 list-disc space-y-1 border-t border-border pt-2 pl-4 text-[11.5px] text-muted-foreground">
                <li>每篇每类至多计一次，同串同作者相同商品、主题与行为已合并；规则抽取线索不等同于已核实买家数。</li>
                <li>有效、无效与复发可能来自不同个体与处理方式，不可直接推断成功率或退货率。</li>
                {review.population && (
                  <li>
                    独立分层抽样读取 {review.population.read.toLocaleString()} 条评论（常规统计基线 {review.population.baseline.toLocaleString()} 条），两个样本分母独立、不可相加。
                  </li>
                )}
                {trace && (
                  <li>
                    语义精排 {trace.densePassages ?? trace.reranked} 段 / 推理核查 {(trace.checked ?? 0) + (trace.probes ?? 0)} 项（{trace.model} · {(trace.elapsedMs / 1000).toFixed(1)}s）。
                  </li>
                )}
              </ul>
            </PopoverContent>
          </Popover>
          <Button type="button" size="xs" variant="outline" onClick={() => setOrdersOpen(true)}>
            <Calculator size={13} />
            <span>核对订单退货率</span>
          </Button>
        </div>
      </div>

      {/* 2. Clean 3-Tab Switcher */}
      <nav className="cb-nav" aria-label="消费者经历工作区">
        {['判断与依据', '跨案例核查', '执行与复盘'].map((name, i) => (
          <button type="button" key={name} aria-pressed={tab === i} onClick={() => setTab(i)}>
            <small>0{i + 1}</small> {name}
          </button>
        ))}
      </nav>

      {/* 3. Tab 0: Primary Decision Summary + Collapsible Robustness Strip + Scenarios & Cases */}
      {tab === 0 && view.plan && view.lead && (
        <section className="cb-next">
          <div>
            <small>本次建议核查</small>
            <h3>{view.plan.target}</h3>
            <p>{view.plan.evidence}</p>
          </div>
          <div>
            <small>下一步行动</small>
            <strong>{view.plan.action}</strong>
            <p>{view.plan.decision}</p>
          </div>
          <div className="cb-next-actions">
            <Button type="button" size="xs" variant="outline" onClick={() => onOpen(view.lead!.ref.id, '核对依据', view.lead!)}>
              查看依据 ↗
            </Button>
            {view.counterpart && (
              <Button type="button" size="xs" variant="outline" onClick={() => onOpen(view.counterpart!.ref.id, '不同结果', view.counterpart!)}>
                不同结果 ↗
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="brand"
              onClick={() => {
                setJob(review.task === 'listing' ? 1 : review.task === 'repair' ? 2 : 0);
                select('');
                search('');
                pick(view.lead!.topic);
                setTab(2);
              }}
            >
              开始核查
            </Button>
          </div>
        </section>
      )}

      {/* Collapsible Robustness & Sampling Verification Strip (keeps Tab 0 crisp & scannable) */}
      {tab === 0 && hasRobustness && (
        <div className="cb-robust-wrap">
          <button
            type="button"
            className="cb-robust-trigger"
            aria-expanded={robustnessOpen}
            onClick={() => setRobustnessOpen((v) => !v)}
          >
            <span className="cb-robust-left">
              <ShieldCheck size={15} />
              <strong>稳健性与抽样核验</strong>
              <span className="cb-robust-pills">
                {review.population && (
                  <span className="cb-pill">独立抽样 +{review.population.additional.toLocaleString()} 评论</span>
                )}
                {comparison && (
                  <span className={`cb-pill ${comparison.factors.length > 0 ? 'is-ok' : ''}`}>
                    换批对照 {comparison.factors.length > 0 ? `${comparison.factors.length} 项稳定` : '无显著重复因子'}
                  </span>
                )}
                {patterns.length > 0 && (
                  <span className={`cb-pill ${independent.length > 0 ? 'is-ok' : ''}`}>
                    去最大源后 {independent.length} 项保留
                  </span>
                )}
              </span>
            </span>
            <span className="cb-robust-toggle">
              <span>{robustnessOpen ? '收起核验明细' : '展开核验明细'}</span>
              <ChevronDown size={14} style={{ transform: robustnessOpen ? 'rotate(180deg)' : undefined, transition: 'transform 150ms' }} />
            </span>
          </button>

          {robustnessOpen && (
            <div className="cb-robust-body">
              {review.population && (
                <div className="cb-population">
                  <div>
                    <strong>评论独立抽样</strong>
                    <small>
                      全库命中 {review.population.threads.toLocaleString()} 串 · 核查 {review.population.considered.toLocaleString()} 串
                    </small>
                  </div>
                  <div>
                    <strong>{review.population.eligible.toLocaleString()}</strong>
                    <small>可读评论</small>
                  </div>
                  <div>
                    <strong>{review.population.read.toLocaleString()}</strong>
                    <small>分层读取</small>
                  </div>
                  <div>
                    <strong>{review.comments.toLocaleString()}</strong>
                    <small>通过范围核对</small>
                  </div>
                  <button
                    type="button"
                    disabled={archived || !review.population.ref}
                    onClick={() => onOpen(review.population!.ref!.id, '常规抽样未读到的评论', {})}
                  >
                    +{review.population.additional.toLocaleString()} 条
                    <small>常规抽样未读到（贡献 {extra} 条候选）</small>
                  </button>
                </div>
              )}

              {comparison && (
                <section className="cb-evidence">
                  <div className="cb-row">
                    <h3>换一批讨论，差异还在吗？</h3>
                    <small>对照单位 · 讨论串（已剔除 {comparison.removed} 串作者重叠）</small>
                  </div>
                  {comparison.factors.map((f) => (
                    <article className="cb-factor" key={f.term}>
                      <div>
                        <strong>{f.term}</strong>
                        <small>两批中均更常伴随目标行为出现</small>
                      </div>
                      {[2, 3].map((i) => (
                        <div key={i}>
                          <span>
                            {i === 2 ? '行为组' : '对照组'} {f.counts[i]} / {comparison.totals[i]} 串
                          </span>
                          <i>
                            <b style={{ width: (100 * f.counts[i]) / comparison.totals[i] + '%' }} />
                          </i>
                        </div>
                      ))}
                      <Button type="button" size="xs" variant="ghost" onClick={() => onOpen(archived ? f.example.id : f.ref.id, f.term, f)}>
                        核查差异 ↗
                      </Button>
                    </article>
                  ))}
                  {!comparison.factors.length && (
                    <p>
                      {comparison.tested
                        ? '没有候选词在另一批讨论中重复出现相同方向的差异，暂不建议据此做产品改动。'
                        : '两组可比材料不足，暂不判断哪些表达更常与该行为一起出现。'}
                    </p>
                  )}
                </section>
              )}

              {patterns.length > 0 && (
                <div className="cb-evidence">
                  <div className="cb-row">
                    <h3>去掉最大来源，线索还在吗？</h3>
                    <small>按讨论串去重 · 浅色原范围 / 深色移除最大分组后</small>
                  </div>
                  <div className="cb-patterns">
                    {patterns.slice(0, 5).map((p) => (
                      <div key={p.kind + p.topic} className="cb-pattern-row">
                        <strong>
                          {topics[p.topic][0]}
                          <small>{actions[p.kind]}</small>
                        </strong>
                        <i>
                          <em style={{ width: (100 * p.threads) / Math.max(1, ...patterns.map((x) => x.threads)) + '%' }}>
                            <b style={{ width: (100 * p.remaining) / Math.max(p.threads, 1) + '%' }} />
                          </em>
                        </i>
                        <span>
                          {p.threads} 串 → 剩 {p.remaining} 串
                        </span>
                        <div className="cb-pattern-actions">
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={() => {
                              pick(p.topic);
                              select(p.kind);
                              search('');
                              more(4);
                            }}
                          >
                            按此筛选
                          </Button>
                          {!archived && (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              onClick={() => onOpen(p.ref.id, topics[p.topic][0] + ' · ' + actions[p.kind], {})}
                            >
                              原文 ↗
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 0 && groups.length > 0 && (
        <div className="cb-compare">
          <div className="cb-row">
            <h3>哪些场景值得复查</h3>
            <small>点击场景卡片筛选下方代表经历</small>
          </div>
          <div className="cb-strip">
            {groups.map(({ k, c, total }) => (
              <button
                key={k}
                type="button"
                aria-pressed={condition === k}
                onClick={() => {
                  pick(condition === k ? '' : k);
                  select('');
                  search('');
                  more(4);
                }}
              >
                <strong>
                  {topics[k]?.[0]} {total > 0 ? total + ' 条相关行为' : '补充线索'}
                </strong>
                <span>
                  {Object.entries(c)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 3)
                    .map(([a, n]) => actions[a] + ' ' + n)
                    .join(' · ')}
                </span>
                <small>
                  有效 {c.helped ?? 0} · 无效 {c.failed ?? 0} · 复发 {c.relapse ?? 0}
                </small>
              </button>
            ))}
          </div>
          {condition && (
            <p className="cb-condition-hint">
              <b>{topics[condition][0]}：</b>
              {topics[condition][1]}。{topics[condition][3]}。
            </p>
          )}
        </div>
      )}

      {tab === 0 && (
        <div className="cb-body">
          <aside>
            <h3>
              行为线索 <small>记录数</small>
            </h3>
            {entries.map(([key, n]) => (
              <button
                type="button"
                key={key}
                className="cb-bar"
                aria-pressed={filter === key}
                onClick={() => {
                  select(filter === key ? '' : key);
                  more(4);
                }}
              >
                <span>{actions[key] ?? key}</span>
                <b>{n}</b>
                <i>
                  <em style={{ width: Math.max(1, (n / max) * 100) + '%' }} />
                </i>
              </button>
            ))}
          </aside>
          <div className="cb-cases">
            <div className="cb-row">
              <h3>
                {filter ? actions[filter] : '代表经历'} <small>{relevant.length} 条</small>
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {(filter || find || condition) && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      search('');
                      select('');
                      pick('');
                    }}
                  >
                    清除筛选
                  </Button>
                )}
                <input
                  className="wb-input"
                  aria-label="筛选代表经历"
                  type="search"
                  placeholder="型号、场景、月份…"
                  value={find}
                  onChange={(e) => search(e.target.value)}
                />
              </div>
            </div>
            {!relevant.length && <p>没有对应的代表摘录。请调整筛选或核查原始资料。</p>}
            {relevant.slice(0, limit).map((e) => (
              <article key={e.ref.id}>
                <div className="cb-row">
                  <strong>
                    {e.product || '型号待核'} <small>{topics[e.topic]?.[0]}</small>
                  </strong>
                  <span>{actions[e.kind]}</span>
                </div>
                <blockquote>{e.quote}</blockquote>
                {e.cause && (
                  <p>
                    <b>当事人给出的原因片段：</b>
                    {e.cause}
                  </p>
                )}
                <div className="cb-meta">
                  <span>
                    {[e.additional ? '独立抽样补入' : '', e.day, e.community, roles[e.role], e.check ? verification[e.check] : '规则候选', e.duration, e.money]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <Button type="button" size="xs" variant="ghost" onClick={() => onOpen(e.ref.id, getTitle(e), e)}>
                    核对原文 <ArrowUpRight size={13} />
                  </Button>
                </div>
                {!!e.stages.length && (
                  <p className="cb-journey">
                    同作者发言顺序 ·{' '}
                    {e.journey?.map((j) => [j.day, j.product, actions[j.kind]].filter(Boolean).join(' ')).join(' → ') ||
                      e.stages.map((s) => actions[s]).join('、')}
                    {!archived && e.context && (
                      <Button type="button" size="xs" variant="ghost" onClick={() => onOpen(e.context!.id, '同串发言', e)}>
                        查看同串发言
                      </Button>
                    )}
                  </p>
                )}
              </article>
            ))}
            {limit < relevant.length && (
              <Button type="button" size="xs" variant="outline" onClick={() => more(limit + 6)}>
                再看 {Math.min(6, relevant.length - limit)} 条经历
              </Button>
            )}
          </div>
        </div>
      )}

      {/* 4. Tab 1: Cross-Case Independent Retrieval */}
      {tab === 1 && (
        <div className="cb-work">
          <div className="cb-row">
            <h3>独立检索 · 原结论可能遗漏了什么</h3>
            <small>同款、相近条件下的不同结果可构成反例</small>
          </div>
          <div className="cb-tabs">
            {evidenceRoutes.map(([k, v]) => (
              <button type="button" key={k} aria-pressed={mode === k} onClick={() => changeMode(k)}>
                {v}
              </button>
            ))}
          </div>
          {(mode === 'clusters' ? trace?.clusters : trace?.matches.filter((m) => m.route === mode))?.map((m) => (
            <article key={m.ref.id} className="cb-match">
              <strong>
                {'term' in m
                  ? m.term + ' · ' + m.threads + ' 串'
                  : m.day + ' ' + (m.opposite === 'support' ? '相反陈述有支持，需核对场景' : m.check ? verification[m.check] : '待核查')}
              </strong>
              <blockquote>{m.quote}</blockquote>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button type="button" size="xs" variant="ghost" onClick={() => onOpen('example' in m ? m.example.id : m.ref.id, '核对摘录', m)}>
                  核对原文 <ArrowUpRight size={13} />
                </Button>
                {!archived && 'term' in m && (
                  <Button type="button" size="xs" variant="ghost" onClick={() => onOpen(m.ref.id, m.term, m)}>
                    检查全部提及
                  </Button>
                )}
              </div>
            </article>
          ))}
          {!(mode === 'clusters' ? trace?.clusters.length : trace?.matches.some((m) => m.route === mode)) && (
            <p>没有可展示的独立材料，不能据此判断不存在反例。</p>
          )}
        </div>
      )}

      {/* 5. Tab 2: Execution & Auto-Persisted Checklist */}
      {tab === 2 &&
        (!checklist.length ? (
          <div className="cb-work">
            <p>当前筛选缺少可执行案例。</p>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                select('');
                pick('');
                search('');
                setTab(0);
              }}
            >
              回到全部依据
            </Button>
          </div>
        ) : (
          <div className="cb-work">
            <div className="cb-row">
              <h3>
                <ClipboardList size={17} /> 把线索转为验证任务
              </h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <small style={{ color: 'var(--ds-signal-strong)' }}>已自动暂存本机</small>
                <Button type="button" size="xs" variant="outline" onClick={() => exportText(JSON.stringify({ signature, notes, status }), '研究进度.json')}>
                  备份进度 (JSON)
                </Button>
                <label className="cb-file-btn">
                  <span>导入备份</span>
                  <input
                    type="file"
                    accept=".json"
                    onChange={(e) => {
                      void restore(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <Button type="button" size="xs" variant="brand" onClick={download}>
                  <Download size={13} /> 导出清单 (MD)
                </Button>
              </div>
            </div>
            <div className="cb-tabs">
              {jobs.map((name, i) => (
                <button key={name} type="button" aria-pressed={i === job} onClick={() => setJob(i)}>
                  {name}
                </button>
              ))}
              {message && (
                <span role="status" style={{ fontSize: 12, color: 'var(--ds-signal-strong)', marginLeft: 8 }}>
                  {message}
                </span>
              )}
            </div>
            {checklist.map((k) => (
              <div key={k} className="cb-task">
                <strong>
                  <CheckCheck size={15} />
                  {topics[k][0]}
                </strong>
                <div>
                  {topics[k][job + 1]}
                  <small>
                    依据 ·{' '}
                    {relevant
                      .filter((e) => e.topic === k)
                      .map((e) => e.product || e.day || roles[e.role])
                      .slice(0, 3)
                      .join('、')}
                  </small>
                </div>
                <select
                  className="wb-select"
                  aria-label={topics[k][0] + '进度'}
                  value={status[keyFor(k)] || states[0]}
                  onChange={(e) => mark({ ...status, [keyFor(k)]: e.target.value })}
                >
                  {states.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <input
                  className="wb-input"
                  maxLength={2000}
                  placeholder="复核结果或待补材料"
                  aria-label={topics[k][0] + '复核结果'}
                  value={notes[keyFor(k)] || ''}
                  onChange={(e) => record({ ...notes, [keyFor(k)]: e.target.value })}
                />
              </div>
            ))}
          </div>
        ))}

      {/* 6. Dedicated Right-Hand Drawer for Order Return-Rate Verification */}
      <Drawer open={ordersOpen} onOpenChange={setOrdersOpen}>
        <DrawerContent side="right" className="w-[460px] max-w-[94vw] overflow-y-auto p-6">
          <DrawerTitle className="flex items-center gap-2 text-base font-bold">
            <Calculator size={17} style={{ color: 'var(--ds-signal-strong)' }} />
            <span>用自有订单核对退货率</span>
          </DrawerTitle>
          <DrawerDescription className="mt-1 mb-4 text-xs text-muted-foreground">
            将社媒研究线索与店铺两期真实订单退货率对照，避免误判退货主因。
          </DrawerDescription>
          <OrdersCalculator themes={groups.map((g) => g.k)} />
        </DrawerContent>
      </Drawer>
    </section>
  );
}
