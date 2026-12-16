import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ShieldCheck } from "lucide-react";

import { request, scopeLabels, writeScope, scheduleNotice } from "./lib/mcpClient";
const base = "/api/v1/mcp/oauth";
const clientPath = base+"/clients";
const names = (scopes:string[]) => scopes.map(s=>scopeLabels[s]).join("、");
const endpoint = () => window.location.origin+"/api/v1/mcp";

const post = (url:string, body:unknown) => request(url, {
  method:"POST", headers:{"Content-Type":"application/json"},redirect:"error",body:JSON.stringify(body),
});

type Client = {id:string; label:string; redirectUri:string; scopes:string[]; resource:string};
type Registration = {enabled:boolean;local:boolean;resource:string;clients:Client[]};
type Consent = Omit<Client,"id"> & {account:string;clientId:string};

export function OAuthConsent({ticket,onNavigate}:{ticket:string;onNavigate?:(path:string)=>void}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const path = base+"/requests/"+encodeURIComponent(ticket);
  const {data,isError} = useQuery<Consent>({
    queryKey:["oauth-consent",ticket], queryFn:({signal})=>request(path,{signal,cache:"no-store"}),
    gcTime:0,retry:false,refetchOnWindowFocus:false,
  });
  const writes = data?.scopes.filter(writeScope) ?? [];
  const callback = data && new URL(data.redirectUri);
  async function decide(approve:boolean, confirmWrites=false) {
    if (!callback || busy) return;
    setBusy(true);
    try {
      const {redirect} = await post(path,{approve,confirmWrites:confirmWrites || undefined});
      const target = new URL(redirect);
      target.search = "";
      if (target.href!==callback.href) throw new Error("回调地址已变化，请重新发起授权。");
      window.location.replace(redirect);
    } catch (e) {
      setError(e instanceof Error ? e.message : "授权失败，请在客户端重试。");
      setBusy(false);
    }
  }
  return <section className="ds-page service-tools">
    <header><h2><ShieldCheck/>确认 MCP 授权</h2><a href="/settings?tab=mcp" onClick={(e)=>{if(onNavigate&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey){e.preventDefault();onNavigate('/settings?tab=mcp');}}}>返回我的连接</a></header>
    {isError || window.top!==window.self || (data && data.resource!==endpoint())
      ? <p role="alert">请求已过期、账户不匹配或地址不正确。请回到客户端重新发起授权。</p>
      : !data || !callback ? <p>正在核对客户端…</p>
      : <form className="service-form" onSubmit={e=>{
        e.preventDefault();
        void decide(true,new FormData(e.currentTarget).has("confirmWrites"));
      }}>
        <h3>{data.label} 请求访问 {data.account}</h3>
        <div className="service-config" style={{overflowWrap:"anywhere"}}>
          <strong>授权结果将返回 {callback.host}</strong>
          <p>{data.redirectUri}</p><p>客户端 ID {data.clientId}</p>
          <p>服务地址 {data.resource}</p>
        </div>
        <p>允许读取 {names(data.scopes.filter(s=>!writes.includes(s)))}。令牌有效期为 1 小时，可在个人 MCP 页面随时吊销。</p>
        {writes.length>0 && <div>
          <label><input name="confirmWrites" type="checkbox" required/> 我确认允许客户端直接执行{names(writes)}。</label>
          <p>每次新写入占一次 MCP 额度，新建报告还会占用一次报告额度。吊销后已提交的任务会保留。</p>
          {writes.some(s=>s.startsWith("schedule.")) && <p>{scheduleNotice}</p>}
        </div>}
        <p>仅在你刚刚发起连接且认识回调地址时授权。客户端保存的数据无法通过吊销收回。</p>
        <header>
          <button type="button" className="ds-btn" disabled={busy} onClick={()=>void decide(false)}>拒绝</button>
          <button className="ds-btn ds-btn--brand" disabled={busy}>允许并返回客户端 <ArrowRight size={16}/></button>
        </header>
      </form>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

export function OAuthClients({refreshKeys}:{refreshKeys:()=>void}) {
  const {data,refetch,isError} = useQuery<Registration>({
    queryKey:["oauth-clients"],queryFn:({signal})=>request(clientPath,{signal,cache:"no-store"}),
    gcTime:0,retry:false,
  });
  const [status,setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  async function run(action:()=>Promise<void>) {
    setBusy(true);
    setStatus("");
    try { await action(); await refetch(); }
    catch (e) { setStatus(e instanceof Error ? e.message : "操作失败，请重试。"); }
    finally { setBusy(false); }
  }
  return <details className="service-config">
    <summary>OAuth 授权码接入 · PKCE S256{data?.clients.length ? " · "+data.clients.length+" 个客户端":""}</summary>
    {isError ? <button className="ds-btn" onClick={()=>void refetch()}>重新读取客户端</button>
      : !data ? <p>正在读取…</p>
      : <>
        {!data.enabled || data.resource!==endpoint()
          ? <p>当前地址未开放 OAuth。请通过与 APP_ORIGIN 一致的 HTTPS 站点或本地开发地址访问。</p>
          : <>
            {data.local && <p>当前为本机开发地址，仅供本机验证。</p>}
            <p>适用于可预先配置客户端 ID 的公共客户端，无需密钥。请从客户端取得固定回调地址，登记后填入生成的 ID 并在客户端发起登录。</p>
            <form className="service-form" onSubmit={e=>{
              e.preventDefault();
              const form = e.currentTarget;
              const fields = new FormData(form);
              const rawScopes = new Set(fields.getAll("scope").map(String));
              if (rawScopes.has("project.save")) rawScopes.add("study");
              if (rawScopes.has("report.create")) { rawScopes.add("study"); rawScopes.add("report"); }
              if (rawScopes.has("schedule.draft") || rawScopes.has("schedule.control")) rawScopes.add("schedule.read");
              void run(async()=>{
                const {clientId} = await post(clientPath,{
                  label:fields.get("label"),redirectUri:fields.get("redirectUri"),scopes:[...rawScopes],
                });
                form.reset();
                setStatus("已登记客户端 ID "+clientId+"。尚未授权，请在客户端发起连接。");
              });
            }}>
              <div className="wb-grid-2">
                <label>客户端名称 <input name="label" required maxLength={60} placeholder="例如 本地研究客户端"/></label>
                <label>固定回调地址 <input name="redirectUri" type="url" required maxLength={512} placeholder="http://127.0.0.1:4321/callback"/></label>
              </div>
              <p>仅支持完整的 HTTPS 地址或带固定端口的本机回环地址，不含查询参数和片段。请核对域名，避免将授权码发送给其他人。</p>
              <div>最大授权范围 {Object.entries(scopeLabels).map(([id,label])=><label key={id} style={{marginRight:12}}>
                <input name="scope" type="checkbox" value={id} defaultChecked={id==="feed"}/> {label}
              </label>)}</div>
              <p>保存需要读取研究，生成报告还需要读取报告。计划写入需要读取计划。每次登录需在浏览器确认实际权限，令牌有效期 1 小时。</p>
              <button className="ds-btn" disabled={busy}>登记 OAuth 客户端</button>
            </form>
          </>}
        {data.clients.map(c=><div className="service-entry" key={c.id}>
          <div style={{minWidth:0,flex:"1 1 300px"}}>
            <strong>{c.label}</strong> · {names(c.scopes)}<p>{c.redirectUri}</p>
            <label>客户端 ID <input readOnly value={c.id} onFocus={e=>e.target.select()}/></label>
            <p>scope <code>{c.scopes.join(" ")}</code></p>
            {c.resource!==endpoint() && <p>此客户端登记在另一服务地址。请删除后重新登记。</p>}
          </div>
          <button disabled={busy} className="ds-btn" onClick={()=>{
            if (window.confirm("移除 "+c.label+" 并吊销它的全部令牌和待确认请求？")) void run(async()=>{
              await request(clientPath+"/"+c.id,{method:"DELETE"});
              refreshKeys();
              setStatus("已移除客户端并吊销相关令牌。");
            });
          }}>移除并吊销</button>
        </div>)}
      </>}
    {status && <p role="status">{status}</p>}
  </details>;
}

