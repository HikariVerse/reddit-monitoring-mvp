import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Cable, ShieldCheck } from 'lucide-react'
import './styles/service-tools.css'

type Key = { id: string; label: string; scopes: string[]; active: boolean; expiresAt: string };
const labels: Record<string,string> = { feed: "资讯", study: "研究与证据", report: "报告与运行进度" };
const path = "/api/v1/personal-mcp";

async function request(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error?.message || "请求失败");
  return body;
}

export default function PersonalMcp() {
  const { data:keys, refetch:refresh, isError } = useQuery<Key[]>({
    queryKey:["personal-mcp"], queryFn:async ({signal})=>(await request(path,{signal,cache:"no-store"})).keys,
    staleTime:0, gcTime:0, retry:false,
  });
  const [secret, setSecret] = useState<{id:string; token:string}>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const endpoint = window.location.origin + "/api/v1/mcp";
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setStatus("");
    try { await action(); }
    catch (e) { setStatus(e instanceof Error ? e.message : "请稍后重试"); }
    finally { setBusy(false); }
  }

  return <section className="ds-page service-tools mcp-tools">
    <header><h2><Cable size={23}/>个人 MCP 连接</h2><a href="/docs?guide=mcp">接入指南 ↗</a></header>
    <p>仅允许读取所选内容。请使用支持 Streamable HTTP 和自定义请求头的客户端。只连接可信服务，撤销后无法收回客户端已保存的内容。</p>
    <details className="service-config"><summary>客户端配置示例 · HTTP</summary>
      <p>按客户端格式填入以下字段。将占位符替换为安全存储的令牌，配置文件请勿公开。</p>
      <pre>{JSON.stringify({url:endpoint,headers:{Authorization:'Bearer <个人令牌>'}},null,2)}</pre>
      <p>可按范围发现 news、reports、report、report_runs、study 和 evidence 工具。账户未开放导出时，普通成员无法创建连接。</p>
    </details>
    <label>服务地址 <input style={{width:"100%"}} readOnly value={endpoint} onFocus={e=>e.target.select()}/></label>
    {!secret && <form className="service-form" onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const scopes = data.getAll("scope");
      if (!scopes.length) return setStatus("至少选择一种内容");
      void run(async () => {
        const created = await request(path, { method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify({label:data.get("label"), days:Number(data.get("days")), scopes}) });
        setSecret(created);
        await refresh();
      });
    }}>
      <h3><ShieldCheck size={18}/>授权给新客户端</h3><label>连接名称 <input required pattern=".*\S.*" name="label" maxLength={60} placeholder="例如 桌面助手"/></label>
      <div className="mcp-scopes">允许读取 {Object.entries(labels).map(([id, label]) => <label key={id} style={{ marginRight:16 }}>
        <input type="checkbox" name="scope" value={id} defaultChecked={id==="feed"}/> {label}
      </label>)}</div>
      <label>有效期 <select name="days" defaultValue="7">{[1,7,30,90].map(n=><option key={n} value={n}>{n} 天</option>)}</select></label>
      <button className="ds-btn ds-btn--brand" disabled={busy}>创建只读凭据</button>
    </form>}
    {secret && <div className="service-form">
      <label>Authorization 请求头的值，仅展示一次
        <input style={{width:"100%"}} readOnly value={"Bearer "+secret.token} onFocus={e=>e.target.select()}/>
      </label>
      <button className="ds-btn" onClick={()=>void run(async()=>{
        try { await navigator.clipboard.writeText("Bearer "+secret.token); setStatus("已复制"); }
        catch { setStatus("复制失败，请选中上方文本手动复制。"); }
      })}>复制</button>
      <button className="ds-btn" disabled={busy} onClick={()=>void run(async()=>{
        const body = await request(endpoint,{method:"POST",credentials:"omit",
          headers:{Authorization:"Bearer "+secret.token,"Content-Type":"application/json",Accept:"application/json, text/event-stream"},
          body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"})});
        setStatus("已连接，可用工具 "+body.result.tools.map((t:{name:string})=>t.name).join("、"));
      })}>连接自检</button>
      <button className="ds-btn" onClick={()=>{setSecret(undefined);setStatus("");}}>已保存，隐藏凭据</button>
    </div>}
    {status&&<div role="status">{status}</div>}
    <h3>我的连接</h3>
    {isError ? <button className="ds-btn" onClick={()=>void refresh()}>读取连接失败，重试</button>
      :!keys ? "正在加载…" : !keys.length ? <p>还没有连接</p> : keys.map(k=><div className="service-entry" key={k.id}>
      <strong>{k.label}</strong> · {k.scopes.map(s=>labels[s]).join("、")} · {k.active?"到期":"已失效"} {new Date(k.expiresAt).toLocaleString()}
      <button className="ds-btn" disabled={busy} onClick={()=>{
        if (window.confirm("确认吊销 "+k.label+"？客户端将无法继续访问。")) void run(async()=>{
          await request(path+"/"+k.id,{method:"DELETE"});
          if (secret?.id===k.id) setSecret(undefined);
          await refresh();
        });
      }}>吊销</button>
    </div>)}
  </section>;
}
