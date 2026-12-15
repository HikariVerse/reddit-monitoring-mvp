import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Copy, Download, FileText } from "lucide-react";
import { useI18n } from "../i18n/translations";

type Props = {kind:"ai"|"news"|"report"|"study";id:string};
export function BriefExport(props:Props) {
  return <ExportActions key={props.kind+props.id} {...props}/>;
}

function ExportActions({kind,id}:Props) {
  const {t}=useI18n();
  const client=useQueryClient();
  const active=useRef<AbortController|null>(null);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function load(action:"copy"|"json"|"markdown") {
    if (active.current) return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);
    setMessage(t("Checking access…","正在核对权限…"));
    const format=action==="json"?"json":"markdown";
    const group=kind==="study"||kind==="report"?"research":"content";
    try {
      const response=await fetch("/api/v1/"+group+"/brief/"+kind+"/"+encodeURIComponent(id)+"?format="+format,{
        signal:controller.signal,cache:"no-store",redirect:"error",credentials:"same-origin",
      });
      if (!response.ok || !response.headers.get("content-type")?.includes(format)) {
        if (group==="research" && [401,403,404,410].includes(response.status)) {
          void client.invalidateQueries({queryKey:["snapshot-access",kind,id]});
        }
        setMessage(response.status===403 || response.status===401
          ? t("Sign in and check access and export permissions.","请核对登录状态、资料权限和导出权益。")
          : t("Brief unavailable. Check that the source still exists and is visible.","简报不可用，请核对来源是否仍然有效且可见。"));
        return;
      }
      const body=await response.text();
      if (controller.signal.aborted) return;
      if (action==="copy") {
        try {
          await navigator.clipboard.writeText(body);
          setMessage(t("Markdown copied.","已复制 Markdown。"));
        } catch {
          setMessage(t("Clipboard blocked. Download the Markdown file instead.","剪贴板不可用，请下载 Markdown 文件。"));
        }
        return;
      }
      const url=URL.createObjectURL(new Blob([body],{type:response.headers.get("content-type")!}));
      const a=document.createElement("a");
      a.href=url;
      a.download="siftline-"+kind+"-"+id+(format==="json"?".json":".md");
      a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      setMessage(t("Download requested.","已请求下载。"));
    } catch {
      if (!controller.signal.aborted) setMessage(t("Unable to load. Try again.","读取失败，请稍后重试。"));
    } finally {
      active.current=null;
      setBusy(false);
    }
  }
  return <details className="print:hidden" style={{minWidth:0,maxWidth:"100%"}}>
    <summary className="ds-btn ds-btn--ghost" style={{cursor:"pointer",width:"fit-content"}}>
      <FileText size={14}/>{t("Citable brief","引用简报")}
    </summary>
    <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:5,paddingBlock:6}}>
      <button type="button" className="ds-btn ds-btn--ghost" disabled={busy} onClick={()=>void load("copy")}>
        <Copy size={13}/>{t("Copy Markdown","复制 Markdown")}
      </button>
      {(["markdown","json"] as const).map(f=><button type="button" key={f} className="ds-btn ds-btn--ghost" disabled={busy}
        onClick={()=>void load(f)}><Download size={13}/>{f==="json"?"JSON":"Markdown"}</button>)}
      <small role="status" style={{whiteSpace:"normal"}}>{message}</small>
    </div>
  </details>;
}
