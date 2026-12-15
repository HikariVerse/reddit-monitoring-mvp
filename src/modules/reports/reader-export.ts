import { readingBrief, sortValue } from "../../../packages/contracts/src/report-reading";

export function htmlEscape(value: unknown) {
  return String(value ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
    .replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}

export function sortAttributes(value: number | string) {
  const {group,key} = sortValue(value);
  return `data-sort-group="${htmlEscape(group)}" data-sort-key="${htmlEscape(key)}"`;
}

export function briefHtml({notes,en}: ReturnType<typeof readingBrief>) {
  if (!notes.length) return "";
  const t = (zh:string,english:string) => en ? english : zh;
  const esc = htmlEscape;
  return `<section class="decision-brief" aria-labelledby="brief-title">
    <div class="brief-head"><h2 id="brief-title">${t("关键发现与核查","Findings and next steps")}</h2>
    <a class="chapter-jump" href="#sec-executive_summary">${t("查看完整摘要","Full summary")}</a></div>
    ${notes.map(({finding,members,sectionId,populations,denominator,next}, index) =>
      `<article><h3><span aria-hidden="true">${String(index+1).padStart(2,"0")}</span>${esc(finding.title)}</h3>
      <p>${esc(finding.text)}</p>
      ${next ? `<p class="next"><b>${t("下一步","Next")}</b> ${esc(next)}</p>` : ""}
      <div class="brief-meta"><span>${esc(denominator)}</span>
        ${members.length ? `<button type="button" data-open-ev="${esc(members.join(","))}" data-ref-ids="${esc(JSON.stringify(populations.map(p=>p.evidenceId)))}"
          data-ev-title="${esc(finding.title)}" data-module="${esc(sectionId)}">${t("核对原文","Review sources")} (${members.length})</button>` : ""}
        <a class="chapter-jump" href="#sec-${esc(sectionId)}">${t("查看分析","View analysis")} ↗</a>
      </div>
      <div class="brief-meta">${populations.map(p=>`<span>${esc(p.label)} · ${t("已存","Saved")} ${p.savedEvidenceIds.length}/${p.total}</span>`).join("")}</div>
      </article>`).join("")}
    <p class="brief-note">${t("按来源独立统计。个案和讨论量不能推断市场规模或销量。","Each source is counted separately. Individual reports and mentions cannot establish sales.")}</p>
  </section>`;
}

export const readerStyles = `
  .decision-question { display:grid; gap:10px; min-width:0; line-height:1.7; overflow-wrap:anywhere }
  .decision-question > * { min-width:0; margin:0 }
  .decision-question blockquote { padding:8px 14px; border-left:3px solid var(--teal-dark); background:var(--card-alt); break-inside:avoid }
  .decision-question blockquote p { margin:0; font-size:13px }
  [hidden] {display:none!important}
  .paper, .drawer, .ev-list, .ev-item, .chart-hd, .chart-hd>*, .drawer-hd>*, .drawer-bd, .sec-top>* { min-width:0;overflow-wrap:anywhere }
  .hero {padding-bottom:14px;margin-bottom:16px}
  .kpi-sub, .chart-hd > div {max-width:100%;overflow-wrap:anywhere;padding-inline-end:8px;line-break:strict}
  .chart-hd strong {text-wrap:balance}
  .kpi-card {min-width:0}
  .kpi-sub {font-size:12px}
  html[data-theme=dark] .ev-chip {color:var(--teal-dark)}
  .filter-bar {max-width:100%}
  .report-sec {scroll-margin-top:6.2rem}
  @media(max-width:600px) { .filter-bar {position:relative} .report-sec {scroll-margin-top:8px} }
  .hero-tags {gap:5px}
  .hero-sub {font-weight:600}
  .brief-head, .brief-meta, .chapter-links {display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px}
  .brief-head,.chapter-links {justify-content:space-between}
  .brief-head h2 {margin:0;font-size:18px}
  .decision-brief article {padding:14px 0;border-bottom:1px solid var(--line);break-inside:avoid}
  .decision-brief h3 {font-size:15px;line-height:1.6;margin:0}
  .decision-brief h3 span {font-family:ui-monospace,monospace;white-space:nowrap;margin-right:10px;color:var(--teal-dark)}
  .decision-brief p, .hero-purpose {margin:4px 0;font-size:15px;line-height:1.65}
  .decision-brief p.next {color:var(--ink-2);font-size:14px}
  .decision-brief .next b {color:var(--teal-dark);margin-right:4px}
  .decision-brief a,.decision-brief button, .chapter-links a {display:inline-flex;align-items:center;min-height:32px;font:inherit;font-size:13px;font-weight:600;border:0;background:none;color:var(--teal-dark);cursor:pointer;padding:0;text-decoration:underline;text-underline-offset:3px}
  .brief-meta, .decision-brief p.brief-note, .chapter-links, .hero-note {font-size:12px;color:var(--muted);line-height:1.6}
  .decision-brief p.brief-note {margin:10px 0 20px}
  .sec-top,.chart-hd,.ev-foot,.kpi-grid {flex-wrap:wrap}
  .report-sec h2 button, .sortable-table th button {color:inherit;cursor:pointer;font:inherit;background:none;border:0;text-align:left;padding:0}
  .report-sec h2 button:after {content:" −"; color:var(--teal)}
  .report-sec h2 button[aria-expanded=false]:after {content:" ＋"}
  .chapter-links {align-items:baseline;gap:8px}
  .chapter-links details {flex:1;min-width:0}
  .chapter-links summary {cursor:pointer}
  .print-method {display:none}
  .ev-passage {padding:10px;border-left:3px solid var(--teal);background:var(--teal-soft);white-space:pre-wrap;font-size:13px;line-height:1.65;margin-block:8px}
  .drawer,.table-wrap {overscroll-behavior:contain}
  .drawer {height:100dvh}
  .drawer-hd strong {display:block;max-height:18dvh;overflow:auto}
  .drawer-hd button {flex:none}
  .drawer-sources {display:flex;align-items:center;gap:8px;font-size:12px;padding:8px 16px;border-bottom:1px solid var(--line)}
  .drawer-sources select {min-width:0;flex:1;padding:7px;border-radius:7px;border:1px solid var(--line);color:var(--ink);background:var(--card)}
  .drawer-bd {min-height:0;grid-template-columns:minmax(0,1fr)}
  .table-wrap {max-height:35rem;overflow:auto}
  .sortable-table th {position:sticky;top:0;z-index:1}
  .sortable-table :is(td,th) {min-width:5em;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
  .sortable-table :is(td,th):first-child {min-width:9em}
  .sortable-table .mini-btn, .chart-hd .mini-btn, .ev-foot>* {white-space:normal;overflow-wrap:anywhere}
  .ev-item a {flex-shrink:0}
  :focus-visible {outline:2px solid var(--teal);outline-offset:2px}
  @media(max-width:960px) {
    .layout {grid-template-columns:minmax(0,1fr)}
    .toc-toggle {margin-bottom:0}
    .drawer-hd,.drawer-bd,.drawer-search {padding-inline:12px}
    .brief-meta>span:first-child {flex-basis:100%}
    .chart-hd {align-items:flex-start}
    .decision-brief a,.decision-brief button,.mini-btn,.tool-btn,.sortable-table th button {min-height:38px}
    .decision-brief article {padding:10px 0}
    .decision-brief p,.decision-brief p.next {font-size:14px}
    .hero-note {margin-top:4px}
  }
  @media (prefers-reduced-motion: reduce) {
    *,*:before,*:after {scroll-behavior:auto!important;animation:none!important;transition:none!important}
  }
  @media print {
    .chapter-links,.ev-details:not([open]) {display:none!important}
    .print-method {display:block;color:var(--muted);font-size:9pt}
    .chapter-body[hidden], .decision-brief[hidden] {display:block!important}
    .decision-brief :is(button,a),.chapter-links a,.report-sec h2 button:after,.sort-ind {display:none!important}
    .table-wrap {overflow:visible;max-height:none}
    .sortable-table {table-layout:fixed;min-width:0;width:100%;font-size:9pt}
    .sortable-table :is(th,td) {min-width:0!important;position:static;padding:3px;white-space:normal!important}
    .chart-card:has(table) {break-inside:auto}
    .chart-card tr {break-inside:avoid}
    @page {margin:15mm 13mm}
    html[data-theme] {
      color-scheme:light;--card:#fff;--card-alt:#f6f6f6;--bg:#fff;--ink:#111;--ink-2:#222;--muted:#444;
      --teal:#14554c;--teal-dark:#164a43;--teal-soft:#f7faf9;--line:#aaa;
      --warn-bg:#fff;--warn-border:#b09060;--warn-ink:#573e22
    }
    html,body {height:auto!important;overflow:visible!important}
    .decision-question,.table-wrap,.findings {display:block!important}
    .decision-question>* {margin-bottom:8pt}
    .table-wrap {max-height:none!important;overflow:visible!important}
    .sortable-table thead {display:table-header-group}
    .sortable-table th[data-print-label] button {display:none}
    .sortable-table th[data-print-label]::before {content:attr(data-print-label)}
    .sortable-table tr {break-inside:avoid}
    .sortable-table button {font-size:8.5pt;min-width:0;overflow-wrap:anywhere}
    .sortable-table td .mini-btn {display:inline!important;color:inherit;padding:0;border:0}
    .chart-card:has(table) {padding:0;border:0;overflow:visible}
    .chart-hd,.sec-top,.scope-result h3 {break-after:avoid}
    .finding {margin-bottom:8pt}
  }
`;
