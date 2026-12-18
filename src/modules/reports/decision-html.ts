import {purposeLabels,type DecisionReport,type ReportCase} from "../../../packages/contracts/src/report-purpose";
import {evidenceSource,reportSourceName} from "../../../packages/contracts/src/report-presentation";
import {htmlEscape as esc} from "./reader-export";
import type {ReportEvidenceItem,ReportScopeSummary} from "./types";

const css=`
:root{color-scheme:light;--ink:#1e302e;--muted:#536963;--accent:#136454;--line:#d6e0db}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:var(--ink);font:16px/1.7 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
main{max-width:920px;margin:auto;padding:28px clamp(18px,5vw,54px) 48px}
header,nav,.byline,footer{display:flex;flex-wrap:wrap;align-items:baseline;gap:5px 16px;font-size:13px;color:var(--muted)}
header{border-bottom:2px solid var(--ink);padding-bottom:10px}
header b{letter-spacing:.15em;color:var(--accent)}
header time,footer a,.byline a{margin-left:auto}
h1,h2,h3,p,blockquote,ul,ol{margin:0}
h1,h2,h3{line-height:1.4;text-wrap:pretty}
h1{font-size:clamp(24px,4vw,34px);margin:18px 0 6px;letter-spacing:-.02em}
h2{font-size:20px}h3{font-size:16px}
.scope,.question,.why,.detail,.group-description{font-size:14px;color:var(--muted)}
.scope{margin:8px 0}
.flag{display:inline-block;margin-right:8px;padding:1px 7px;background:#fbefdc;color:#764810;border-radius:4px;font-weight:600;font-size:13px}
.summary{margin:20px 0 10px;padding-left:18px;border-left:3px solid var(--accent)}
.summary h2{font-size:21px;color:var(--accent)}
.summary p{margin-top:7px}
.summary b{margin-right:12px}
.missing b{color:#834f22}
nav{margin-top:18px;border-block:1px solid var(--line);padding:10px 0}
a{color:var(--accent);text-underline-offset:.2em}
a:focus-visible{outline:2px solid var(--accent)}
section{margin-top:28px}
section,article{scroll-margin-top:1rem}
:target{outline:2px solid #519889;outline-offset:6px}
article{padding:16px 0;border-bottom:1px solid var(--line)}
article strong{color:var(--accent);margin-right:10px;font-size:13px}
article[data-tone=limited] strong,article[data-tone=counter] strong,article[data-tone=mixed] strong{color:#864319}
blockquote{font:17px/1.7 Georgia,"Songti SC","SimSun",serif;white-space:pre-wrap;margin:9px 0;background:#f3f7f4;padding:11px 15px;border-left:2px solid #95aca1}
mark{color:#283319;background:#edf0ac;font-weight:bold}
.byline{margin-top:8px}
ol,ul{padding-left:1.4em;margin-top:7px}
li+li{margin-top:6px}
li::marker{color:var(--accent)}
table{width:100%;border-collapse:collapse;font-size:14px;text-align:right;margin:12px 0}
td,th{padding:9px 5px;border-bottom:1px solid var(--line);vertical-align:top}
th:first-child{text-align:left;width:50%}
thead{color:var(--muted)}
th small{display:block;font-weight:400;color:var(--muted)}
footer{margin-top:36px;border-top:1px solid var(--line);padding-top:16px}
@media(max-width:540px){header time,footer a,.byline a{margin:0}body,blockquote{font-size:15px}th:first-child{width:38%}main{padding-block:16px}.summary{padding-left:11px}table{font-size:13px}}
@page{size:A4;margin:16mm}
@media print{body,blockquote{font-size:10.5pt}main{padding:0;max-width:none}nav,footer a,.back{display:none}h1{font-size:19pt}h2,.summary h2{font-size:14pt}h3{font-size:12pt}h1,h2,h3,.group-description{break-after:avoid}article,tr,li,blockquote,.summary{break-inside:avoid}article{padding:9px 0}:target{outline:none}mark{border-bottom:1px solid currentColor}a{color:inherit}section{margin-top:16px}}
`;

function page(title:string,content:string){
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; base-uri 'none'; form-action 'none'">
<meta http-equiv="x-dns-prefetch-control" content="off"><meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${css}</style></head>
<body><main id="top">${content}</main></body></html>`;
}

function original(url:string|null) {
  if(!url)return "";
  try{
    const link=new URL(url);
    if(!["http:","https:"].includes(link.protocol)||link.username||link.password)return "";
    return `<a rel="noopener noreferrer" target="_blank" href="${esc(link.href)}">打开原文 ↗</a>`;
  }catch{return "";}
}

// Locate literal runs before escaping. A highlight may span punctuation or HTML metacharacters.
function excerpt({quote,highlights}:ReportCase){
  const terms=[...new Set(highlights.filter(h=>h.trim() && quote.includes(h)))].sort((a,b)=>b.length-a.length);
  if(!terms.length)return esc(quote);
  let result="",plain=0;
  for(let i=0;i<quote.length;){
    const hit=terms.find(term=>quote.startsWith(term,i));
    if(!hit){i++;continue;}
    result+=esc(quote.slice(plain,i))+"<mark>"+esc(hit)+"</mark>";
    i+=hit.length;
    plain=i;
  }
  return result+esc(quote.slice(plain));
}

const statusLabels={
  supported:"原文有直接依据",partial:"部分可核实",insufficient:"证据不足",
  not_detected:"本批未发现直接依据",missing_data:"缺少必要数据",results:"所选资料",
};

type OfflineBrief={
  title:string;createdAt:string;scopes:ReportScopeSummary[];
  evidence:ReportEvidenceItem[];
};

export function decisionHtml(doc:OfflineBrief,brief:DecisionReport,permittedIds:string[]){
  const allowed=new Set(permittedIds);
  const sources=new Map(doc.evidence.filter(row=>allowed.has(row.id)).map(row=>[row.id,row]));
  const seen=new Set<string>();
  const groups=brief.groups.flatMap(group=>{
    const items=group.items.filter(item=>{
      if(seen.has(item.evidenceId))return false;
      seen.add(item.evidenceId);
      return true;
    });
    return items.length?[{...group,items}]:[];
  });
  // Both the authorized section and the stored evidence must agree. Avoid
  // exporting any derived prose if the saved snapshot is incomplete.
  if(groups.some(g=>g.items.some(item=>{
    const row=sources.get(item.evidenceId);
    return !row || !item.quote.trim() || !(row.excerpt.includes(item.quote) || row.title===item.quote);
  })))return page("无法核对引文","<h1>无法核对引文</h1><p>部分原文缺失或与保存的摘录不符。请在站内核对访问权限并重新导出。</p>");

  const digest=brief.status==="results" || brief.purpose==="digest";
  const rate=brief.purpose==="return_rate";
  const targeted=brief.coverage.some(row=>/勾选|定向|选定|手选/.test(row.basis)) ||
    brief.limitations.some(line=>/勾选|定向选样/.test(line));
  const simulated=brief.limitations.some(line=>line.includes("模拟")) ||
    brief.coverage.some(row=>/模拟/.test(row.label+row.basis)) ||
    [...seen].some(id=>sources.get(id)?.title.startsWith("【模拟】"));
  const flags=[simulated?"含模拟资料":"",targeted?"定向选样":""].filter(Boolean);
  const scopes=new Map(doc.scopes.map(scope=>[scope.id,scope]));
  const queries=[...new Set(brief.coverage.map(row=>scopes.get(row.scopeId)?.query.trim()).filter(Boolean))];
  const paragraphs=new Set([doc.title.trim()]);
  const unique=(text:string)=>{
    const value=text.trim();
    if(!value||paragraphs.has(value))return "";
    paragraphs.add(value);
    return esc(value);
  };
  const question=unique(brief.question);
  const headline=unique(brief.headline);
  const basis=unique(brief.basis);
  const action=unique(brief.action);
  const missing=unique(brief.missing);
  const steps=brief.nextSteps.map(unique).filter(Boolean);
  const methods=brief.method.map(unique).filter(Boolean);
  const limits=brief.limitations.map(unique).filter(Boolean);
  const actionLabel=rate?"先核对订单":digest?"使用建议":"优先核查";
  const groupLinks=groups.map((g,i)=>`<a href="#group-${i+1}">${esc(g.title)} · ${g.items.length}</a>`);
  let number=0;
  const articles=groups.map((g,i)=>`<section id="group-${i+1}"><h2>${esc(g.title)}</h2>
    ${g.description?`<p class="group-description">${esc(g.description)}</p>`:""}
    ${g.items.map(item=>{
      const row=sources.get(item.evidenceId)!;
      const n=++number;
      const link=original(row.url);
      const title=item.title||row.title;
      const date=row.publishedAt?.slice(0,10);
      return `<article id="source-${n}" data-tone="${esc(item.tone)}">
        <h3><strong>${String(n).padStart(2,"0")} · ${esc(item.label)}</strong>${esc(title)}</h3>
        ${item.reason && item.reason!==item.quote && item.reason!==title?`<p class="why">${esc(item.reason)}</p>`:""}
        <blockquote>${excerpt(item)}</blockquote>
        <div class="byline"><span>${esc(evidenceSource(row))}${date?" · "+esc(date):""}</span>
        ${link || `<span>${esc(!row.url && row.urlReason || "仅保存摘录，无原文链接")}</span>`}</div>
      </article>`;
    }).join("")}</section>`).join("");
  const coverage=brief.coverage.length?`<section id="coverage"><h2>核查范围</h2>
    ${queries.length?`<p class="detail">${queries.map(esc).join(" · ")}</p>`:""}
    <table><thead><tr><th scope="col">资料来源</th><th scope="col">已核查</th><th scope="col">可用</th><th scope="col">匹配</th></tr></thead><tbody>
    ${brief.coverage.map(row=>{
      const range=scopes.get(row.scopeId)?.range;
      const dates=[...new Set([range?.from,range?.to].filter(Boolean))].join(" 至 ");
      return `<tr><th scope="row">${esc(reportSourceName(row.label))}<small>${[dates,row.basis,row.complete?"":"部分核查"].filter(Boolean).map(esc).join(" · ")}</small></th>
      <td>${esc(row.reviewed)}</td><td>${esc(row.available)}</td><td>${esc(row.matched)}</td></tr>`;
    }).join("")}</tbody></table>
    ${rate?'<p class="detail">这里统计的是资料条数，不能作为订单退货率的分母。</p>':""}</section>`:"";
  const links=[...groupLinks,steps.length?'<a href="#next">后续核查</a>':"",coverage?'<a href="#coverage">核查范围</a>':""].filter(Boolean);
  const denominator=brief.coverage.slice(0,3).map(row=>`${esc(reportSourceName(row.label))} 核查 ${esc(row.reviewed)} / ${esc(row.available)}`).join(" &ensp; ")+
    (brief.coverage.length>3?` &ensp; <a href="#coverage">另有 ${brief.coverage.length-3} 组</a>`:"");
  return page(doc.title,`<header><b>SIFTLINE</b><span>${esc(purposeLabels[brief.purpose])}</span>
    ${!digest?`<span>${esc(statusLabels[brief.status])}</span>`:""}<time>${esc(doc.createdAt.slice(0,10))}</time></header>
    <h1>${esc(doc.title)}</h1>${question?`<p class="question">${question}</p>`:""}
    ${flags.length||denominator?`<p class="scope">${flags.map(flag=>`<span class="flag">${flag}</span>`).join("")}${denominator}</p>`:""}
    ${headline||basis||action||missing?`<div class="summary">
      ${headline?`<h2>${headline}</h2>`:""}${basis?`<p>${basis}</p>`:""}
      ${action?`<p><b>${actionLabel}</b>${action}</p>`:""}
      ${missing?`<p class="missing"><b>仍缺什么</b>${missing}</p>`:""}</div>`:""}
    ${links.length?`<nav aria-label="跳到">${links.join("")}</nav>`:""}
    ${articles}
    ${steps.length?`<section id="next"><h2>后续核查</h2><ol>${steps.map(step=>`<li>${step}</li>`).join("")}</ol></section>`:""}
    ${coverage}
    ${methods.length || limits.length?`<section><h2>方法与限制</h2><ul>${[...methods,...limits].map(line=>`<li>${line}</li>`).join("")}</ul></section>`:""}
    <footer>离线副本仅含已保存的材料。打开外部原文需要联网，请按授权范围分享。<a href="#top">返回开头 ↑</a></footer>`);
}
