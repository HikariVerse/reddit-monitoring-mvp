import './styles/management.css';
import { PageHeader } from '@/components/ui/page-layout';
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { OAuthClients, OAuthConsent } from "./McpOAuth";
import { UpgradeNudgeBanner } from "./components/UpgradeNudgeBanner";
import { request, scopeLabels as labels, scheduleNotice, writeScope } from "./lib/mcpClient";
import "./styles/service-tools.css";

type Key = {
  id: string;
  label: string;
  scopes: string[];
  active: boolean;
  expiresAt: string;
  lastWriteAt: string | null; oauthClientId: string | null;
};
type Connections = {
  keys: Key[];
  writes: { remaining: number; limit: number; reason: string | null };
  reportsRemaining: number;
};
const path = "/api/v1/personal-mcp";

async function discover(endpoint: string, token: string) {
  const send = (method: string, id?: number, params?: object) => request(endpoint, {
    method:"POST", credentials:"omit", cache:"no-store", redirect:"error",
    headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json, text/event-stream"},
    body: JSON.stringify({jsonrpc:"2.0",id,method,params}),
  });
  await send("initialize", 1, {protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"siftline-check",version:"1"}});
  await send("notifications/initialized");
  const { result } = await send("tools/list", 2);
  return result.tools.map((t:{name:string})=>t.name).join("、");
}

export default function PersonalMcp({ onNavigate }: { onNavigate?: (path: string) => void } = {}) {
  const ticket = new URLSearchParams(window.location.search).get("authorize");
  if (ticket) return <OAuthConsent key={ticket} ticket={ticket} onNavigate={onNavigate}/>;
  return <ConnectionsPage onNavigate={onNavigate}/>;
}

function ConnectionsPage({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const { data, refetch:refresh, isError } = useQuery<Connections>({
    queryKey:["personal-mcp"], queryFn:({signal})=>request(path,{signal,cache:"no-store"}),
    staleTime:0, gcTime:0, retry:false,
  });
  const [secret, setSecret] = useState<{id:string; token:string}>();
  const [scopes, setScopes] = useState(["feed"]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const endpoint = window.location.origin + "/api/v1/mcp";
  const writes = scopes.filter(writeScope);
  const canSchedule=scopes.includes("schedule.read");
  const canWrite = Boolean(data?.writes.limit);
  const canSave = scopes.includes("study");
  const canReport = canSave && scopes.includes("report");
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setStatus("");
    try { await action(); }
    catch (e) { setStatus(e instanceof Error ? e.message : "请稍后重试"); }
    finally { setBusy(false); }
  }

  const permission = (key: string, enabled = true) => (
    <label key={key} style={{marginRight:16, display:"inline-flex", alignItems:"center", gap:5}}>
      <input type="checkbox" disabled={!enabled || busy} checked={scopes.includes(key)}
        onChange={e=>{
          const next = new Set(scopes);
          if (e.target.checked) next.add(key);
          else next.delete(key);
          if (!next.has("study")) next.delete("project.save");
          if (!next.has("study") || !next.has("report")) next.delete("report.create");
          if (!next.has("schedule.read")) {
            next.delete("schedule.draft");
            next.delete("schedule.control");
          }
          setScopes([...next]);
        }}/>
      {labels[key]}
    </label>
  );

  return <section className="ds-page management-page service-tools mcp-tools">
    <PageHeader
      title="个人 MCP 连接"
      description="每个客户端使用独立凭据。默认只读，授权写入后客户端可以直接执行所选操作。请仅连接可信服务。"
      actions={<a href="/docs?guide=mcp" onClick={(e) => { if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); onNavigate('/docs?guide=mcp'); } }}>接入指南 ↗</a>}
    />
    {data && (data.writes.remaining <= 0 || Boolean(data.writes.reason)) && (
      <UpgradeNudgeBanner
        title="今日 MCP 写入配额已受限"
        description={data.writes.reason || `当前账户每日写入上限为 ${data.writes.limit} 次；升级 Pro 可将个人 MCP 写入额度提升至 50 次/日。`}
        onNavigate={onNavigate}
      />
    )}
    <label>服务地址 <input readOnly value={endpoint} onFocus={e=>e.target.select()}/></label>
    <OAuthClients refreshKeys={()=>void refresh()}/>
    <details className="service-config"><summary>客户端配置示例 · Streamable HTTP</summary>
      <p>使用支持自定义请求头的客户端。若客户端单独提供 Bearer 令牌输入框，只填令牌。请勿将凭据粘贴到聊天、共享配置或报告中。</p>
      <pre>{JSON.stringify({url:endpoint,headers:{Authorization:"Bearer <个人令牌>"}},null,2)}</pre>
      <p>可通过 news 读取资讯，通过 study、evidence 查研究证据，通过 reports、report_runs、report_run 和 report 查报告。研究 ID 来自探索链接中的 studyId。</p>
      <p>授权后，save_study 可将快照保存到自己的私有项目。create_report 仅使用现有快照，不采集、不调用模型。用返回的 runId 查询 report_run，再用 reportId 读取 report。</p>
      <pre>{JSON.stringify({name:"create_report",arguments:{studyId:"<研究 ID>",requestId:"<本次操作的唯一 ID>"}},null,2)}</pre>
      <p>若提交超时，用原凭据和完全相同的参数重试。每次新建报告都要换一个 requestId。</p>
    </details>
    {!secret && <form className="service-form" onSubmit={e => {
      e.preventDefault();
      const fields = new FormData(e.currentTarget);
      if (!scopes.length) return setStatus("请至少选择一种读取范围。");
      void run(async () => {
        const created = await request(path, { method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify({
            label:fields.get("label"),days:Number(fields.get("days")),scopes,
            confirmWrites:fields.has("confirmWrites") || undefined,
          }) });
        setSecret(created);
        setScopes(["feed"]);
        await refresh();
      });
    }}>
      <h3><ShieldCheck size={18}/>授权给新客户端</h3>
      <label>连接名称 <input required pattern=".*\S.*" name="label" maxLength={60} placeholder="例如 桌面助手"/></label>
      <label>有效期 <select name="days" defaultValue="7">{[1,7,30,90].map(n=><option key={n} value={n}>{n} 天</option>)}</select></label>
      <div className="mcp-scopes">允许读取&nbsp;&nbsp;{permission("feed")}{permission("study")}{permission("report")}{permission("schedule.read")}</div>
      <div className="service-config">
        <div>允许写入&nbsp;&nbsp;{permission("project.save", canWrite && canSave)}{permission("report.create", canWrite && canReport)}</div>
        <div>自动化&nbsp;&nbsp;{permission("schedule.draft",canWrite && canSchedule)}{permission("schedule.control",canWrite && canSchedule)}</div>
        <p>保存需要读取研究，生成报告还需要读取报告。自动化需要读取计划，来源受限时请使用网页。取消读取时会同时取消对应写入。</p>
        {canSchedule && <p>{scheduleNotice} <a href="/settings?tab=automation" onClick={(e) => { if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); onNavigate('/settings?tab=automation'); } }}>自动化中心 ↗</a></p>}
        {data && <p>今日剩余 {data.writes.remaining} / {data.writes.limit} 次写入，报告任务剩余 {data.reportsRemaining} 次。{data.writes.reason}</p>}
      </div>
      {writes.length>0 && <div key={writes.join()}>
        <label><input name="confirmWrites" type="checkbox" required/> 我允许此客户端直接执行{writes.map(s=>labels[s]).join("、")}。</label>
        <p>每次新写入消耗一次写入额度，新建报告还占用一次报告额度。吊销后，已保存的数据和已提交的任务仍会保留。</p>
      </div>}
      <button className="ds-btn ds-btn--brand" disabled={busy || (writes.length>0 && !canWrite)}>
        {writes.length ? "创建含写入权限的凭据" : "创建只读凭据"}
      </button>
    </form>}
    {secret && <div className="service-form">
      <label>Authorization 请求头的值，仅展示一次
        <input readOnly value={"Bearer "+secret.token} onFocus={e=>e.target.select()}/>
      </label>
      <div className="service-metrics">
        <button className="ds-btn" disabled={busy} onClick={()=>void run(async()=>{
          try { await navigator.clipboard.writeText("Bearer "+secret.token); setStatus("已复制请求头的值"); }
          catch { setStatus("复制失败，请选中上方文本手动复制。"); }
        })}>复制请求头的值</button>
        <button className="ds-btn" disabled={busy} onClick={()=>void run(async()=>{
          try { await navigator.clipboard.writeText(secret.token); setStatus("已复制个人令牌"); }
          catch { setStatus("复制失败，请手动复制上方 Bearer 后面的令牌。"); }
        })}>仅复制令牌</button>
        <button className="ds-btn" disabled={busy} onClick={()=>void run(async()=>{
          setStatus("已连接，可用工具 "+await discover(endpoint,secret.token));
        })}>连接自检</button>
        <button className="ds-btn ds-btn--brand" disabled={busy} onClick={()=>{setSecret(undefined);setStatus("");}}>已保存，隐藏凭据</button>
      </div>
      <p>自检只验证握手和工具列表，不提交任务。隐藏后无法再次查看凭据。</p>
    </div>}
    {status&&<div role="status">{status}</div>}
    <header><h3>我的连接</h3><button className="ds-btn" disabled={busy} onClick={()=>void refresh()}>刷新用量与连接</button></header>
    {isError ? <p>读取连接失败，请刷新重试。</p>
      :!data ? "正在加载…" : !data.keys.length ? <p>还没有连接</p> : data.keys.map(k=><div className="service-entry" key={k.id}>
      <div><strong>{k.label}</strong> · {k.oauthClientId ? "OAuth · " : ""}{k.scopes.map(s=>labels[s]).join("、")}
        <p>{k.active?"到期":"已失效"} {new Date(k.expiresAt).toLocaleString()}
          {k.lastWriteAt && " · 最近写入 "+new Date(k.lastWriteAt).toLocaleString()}</p>
      </div>
      <button className="ds-btn" disabled={busy} onClick={()=>{
        if (window.confirm("确认吊销 "+k.label+"？客户端将无法继续访问。已下载的内容不会被收回。")) void run(async()=>{
          await request(path+"/"+k.id,{method:"DELETE"});
          if (secret?.id===k.id) setSecret(undefined);
          await refresh();
        });
      }}>吊销</button>
    </div>)}
  </section>;
}
