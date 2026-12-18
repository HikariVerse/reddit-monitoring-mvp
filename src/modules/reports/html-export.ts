import { decisionHtml } from "./decision-html";
import { chapterGroups, chapterLimitations, distinctFindings, findingContext, readingBrief, readingPurpose, repeatsDecision, sameObservations, shouldCollapse } from "../../../packages/contracts/src/report-reading";
import {scopedConsumer,readConsumer,actions,topics} from '../../../packages/contracts/src/consumer';
import { htmlEscape as esc, briefHtml, sortAttributes, readerStyles } from "./reader-export";
import { evidenceExcerpt, evidenceSource, reportCoverageLine } from "../../../packages/contracts/src/report-presentation";
import { formatReportWindow, summarizeReportScopes } from "../../../packages/contracts/src/reports";
import type {
  ReportChartSpec,
  ReportEvidenceItem,
  ReportScopeSummary,
  ReportSectionData,
} from "./types";

function safeJsonForScriptTag(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function safeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
  } catch {
    return null;
  }
  return null;
}

const CHART_COLORS = ["#1f7471", "#527bc5", "#d68245", "#7667b0", "#788838", "#b45d8e"];

function formatSummaryParagraphs(text: string): string {
  const cleaned = text.trim();
  if (!cleaned) return "";
  const explicit = cleaned.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  if (explicit.length > 1) {
    return explicit.map((p) => `<p>${esc(p)}</p>`).join("");
  }
  if (cleaned.length <= 180) return `<p>${esc(cleaned)}</p>`;
  const sentences = cleaned.split(/(?<=[。！？!?])\s*/).filter(Boolean);
  if (sentences.length <= 2) return `<p>${esc(cleaned)}</p>`;
  const chunks: string[] = [];
  let buf = "";
  for (const s of sentences) {
    if (buf && buf.length + s.length > 165) {
      chunks.push(buf);
      buf = s;
    } else {
      buf += s;
    }
  }
  if (buf) chunks.push(buf);
  return chunks.map((p) => `<p>${esc(p)}</p>`).join("");
}

function renderOfflineSvgChart(chart: ReportChartSpec, en = false): string {
  const pointAttrs = (index: number, seriesIndex = 0) => {
    const point = (chart.series[seriesIndex]?.pointEvidence ?? (seriesIndex === 0 ? chart.pointEvidence : undefined))?.[index];
    return point?.savedEvidenceIds.length ? ` data-open-ev="${esc(point.savedEvidenceIds.join(','))}" data-ref-ids="${esc(JSON.stringify([point.evidenceId]))}" data-ev-title="${esc(`${point.label} · 已保存代表原文 ${point.savedEvidenceIds.length} / 全部文档 ${point.total}`)}"` : '';
  };
  if (chart.kind === "table" && chart.table) {
    const showMembers = chart.pointEvidence?.some(Boolean);
    const head = chart.table.columns.map(c => `<th scope="col">${esc(c)}</th>`).join("");
    const body = chart.table.rows.map((row,index) => {
      const point = chart.pointEvidence?.[index];
      const count = point ? point.savedEvidenceIds.length + "/" + point.total : "—";
      return `<tr>${row.map(c => `<td ${sortAttributes(c)}>${esc(c)}</td>`).join("")}
        ${showMembers ? `<td>${point?.savedEvidenceIds.length ?
          `<button type="button" class="mini-btn"${pointAttrs(index)}>${en ? "Saved" : "已存"} ${count}</button>` : count}</td>` : ""}</tr>`;
    }).join("");
    return `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(chart.title)}">
      <table class="sortable-table"><thead><tr>${head}${showMembers ? `<th data-keep scope="col">${en ? "Sources" : "原文"}</th>` : ""}</tr></thead>
      <tbody>${body}</tbody></table></div>`;
  }

  if (chart.kind === "heatmap" && chart.heatmap && chart.heatmap.xLabels.length > 0 && chart.heatmap.yLabels.length > 0) {
    const hm = chart.heatmap;
    const cols = hm.xLabels;
    const rows = hm.yLabels;
    const valMap = new Map<string, number>();
    let hasNeg = chart.unit==="NSI";
    let maxAbs = 1;
    for (const [xi, yi, v] of hm.values) {
      valMap.set(`${xi}:${yi}`, v);
      if (v < 0) hasNeg = true;
      if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
    }
    const padL = 112;
    const padT = 36;
    const cellW = Math.max(54, Math.min(78, Math.floor((660 - padL) / Math.max(1, cols.length))));
    const cellH = 30;
    const W = padL + cols.length * cellW + 18;
    const H = padT + rows.length * cellH + 16;

    const colorFor = (v: number): string => {
      if (hasNeg) {
        if (v >= 0.45) return "#176b50";
        if (v >= 0.15) return "#7bc4b4";
        if (v > -0.15) return "#f8f9f7";
        if (v > -0.45) return "#e79e9d";
        return "#a43837";
      }
      const ratio = Math.min(1, Math.max(0, v / maxAbs));
      return ratio > 0.66 ? "#1f7471" : ratio > 0.33 ? "#7bc4b4" : "#e6f3f2";
    };

    const colHeads = cols
      .map((c, ci) => `<text x="${padL + ci * cellW + cellW / 2}" y="22" text-anchor="middle" font-size="10.5" class="svg-lbl">${esc(c.length > 7 ? c.slice(0, 6) + "…" : c)}</text>`)
      .join("");
    const cellMarkup: string[] = [];
    for (let ri = 0; ri < rows.length; ri++) {
      const y = padT + ri * cellH;
      cellMarkup.push(`<text x="${padL - 8}" y="${y + 19}" text-anchor="end" font-size="11" class="svg-lbl">${esc(rows[ri].length > 13 ? rows[ri].slice(0, 12) + "…" : rows[ri])}</text>`);
      for (let ci = 0; ci < cols.length; ci++) {
        const x = padL + ci * cellW;
        const v = valMap.get(`${ci}:${ri}`);
        if (v === undefined) {
          cellMarkup.push(`<rect x="${x + 2}" y="${y + 2}" width="${cellW - 4}" height="${cellH - 4}" rx="4" fill="#f8fafc" stroke="#e2e8f0" stroke-width="0.6" />`);
          cellMarkup.push(`<text x="${x + cellW / 2}" y="${y + 19}" text-anchor="middle" font-size="10" fill="#94a3b8">—</text>`);
        } else {
          const bg = colorFor(v);
          const fg = (hasNeg && Math.abs(v) >= 0.45) || (!hasNeg && v / maxAbs > 0.66) ? "#ffffff" : "#0f172a";
          const txt = hasNeg ? (v >= 0 ? `+${v.toFixed(2)}` : v.toFixed(2)) : String(v);
          cellMarkup.push(
            `<g class="svg-bar-row"${pointAttrs(hm.values.findIndex(([xi, yi]) => xi === ci && yi === ri))} data-tip-title="${esc(rows[ri])} × ${esc(cols[ci])}" data-tip-val="${esc(txt)} ${esc(chart.unit)}" data-tip-sub="${esc(chart.subtitle || chart.title)}">` +
            `<rect x="${x + 2}" y="${y + 2}" width="${cellW - 4}" height="${cellH - 4}" rx="4" fill="${bg}" />` +
            `<text x="${x + cellW / 2}" y="${y + 19}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${fg}" pointer-events="none">${esc(txt)}</text></g>`,
          );
        }
      }
    }
    return `<div style="overflow-x:auto"><svg viewBox="0 0 ${W} ${H}" style="min-width:${W}px" class="offline-svg" role="img" aria-label="${esc(chart.title)}">${colHeads}${cellMarkup.join("")}</svg></div>`;
  }

  const labels = chart.xLabels ?? [];
  const primary = chart.series?.[0];
  if (!labels.length || !primary || !primary.data.length) {
    return `<div class="chart-empty">暂无可用于绘图的有效数据点。</div>`;
  }

  if (chart.kind === "horizontal_bar" || (chart.kind === "bar" && labels.length <= 12)) {
    const rows = labels.map((lbl, i) => ({
      label: lbl,
      val: typeof primary.data[i] === 'number' ? primary.data[i] : null,
    }));
    const maxVal = Math.max(1, ...rows.flatMap((r) => r.val === null ? [] : [r.val]));
    const rowH = 32;
    const h = rows.length * rowH + 22;
    const barColor = primary.color || CHART_COLORS[0];
    const bars = rows
      .map((r, i) => {
        const y = 10 + i * rowH;
        const w = r.val === null ? 0 : Math.max(0, Math.round((r.val / maxVal) * 390));
        const valFmt = r.val === null ? '—' : Number.isInteger(r.val) ? r.val.toLocaleString() : r.val.toFixed(1);
        return `<g class="svg-bar-row"${pointAttrs(i)} pointer-events="bounding-box" data-tip-title="${esc(r.label)}" data-tip-val="${esc(valFmt)} ${esc(chart.unit)}" data-tip-sub="${esc(chart.denominator || primary.name)}">
          <rect x="0" y="${y}" width="680" height="${rowH}" rx="6" fill="transparent" pointer-events="all" class="svg-hit" />
          <text x="176" y="${y + 20}" text-anchor="end" font-size="12" pointer-events="none" class="svg-lbl">${esc(r.label.length > 22 ? r.label.slice(0, 21) + "…" : r.label)}</text>
          <rect x="188" y="${y + 7}" width="390" height="18" rx="5" pointer-events="none" class="svg-track" />
          <rect x="188" y="${y + 7}" width="${w}" height="18" rx="5" fill="${esc(barColor)}" pointer-events="none" class="svg-bar" />
          <text x="${196 + w}" y="${y + 20}" font-size="11.5" font-weight="600" pointer-events="none" class="svg-val">${esc(valFmt)}</text>
        </g>`;
      })
      .join("");
    return `<svg viewBox="0 0 680 ${h}" class="offline-svg" role="img" aria-label="${esc(chart.title)}">${bars}</svg>`;
  }

  // Interactive Line / Area Chart with Hover Data Points
  const W = 680;
  const H = 240;
  const padL = 54;
  const padR = 22;
  const padT = 22;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const allVals = chart.series.flatMap((s) => s.data.filter((v): v is number => typeof v === "number" && Number.isFinite(v)));
  const maxVal = Math.max(1, ...allVals);
  const stepX = labels.length > 1 ? plotW / (labels.length - 1) : plotW;

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((frac) => {
      const y = padT + plotH * (1 - frac);
      const val = Math.round(maxVal * frac);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="svg-grid" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" class="svg-axis">${esc(val.toLocaleString())}</text>`;
    })
    .join("");

  const seriesMarkup = chart.series
    .slice(0, 4)
    .map((s, si) => {
      const color = s.color || CHART_COLORS[si % CHART_COLORS.length];
      const coords = s.data.map((v, i) => typeof v === "number" && Number.isFinite(v) ? {
        index: i,
        x: padL + i * stepX,
        y: padT + plotH * (1 - v / maxVal), v,
        lbl: labels[i] ?? `#${i + 1}`,
      } : null);
      // Separate contiguous observed segments. Neither line nor area may bridge a missing day.
      const segments: Array<Array<NonNullable<typeof coords[number]>>> = [];
      let segment: Array<NonNullable<typeof coords[number]>> = [];
      for (const point of coords) {
        if (point) segment.push(point);
        else if (segment.length) { segments.push(segment); segment = []; }
      }
      if (segment.length) segments.push(segment);
      const paths = segments.map((points) => {
        const pts = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
        const area = si === 0 && points.length > 1
          ? `<polygon points="${points[0].x.toFixed(1)},${padT + plotH} ${pts} ${points.at(-1)!.x.toFixed(1)},${padT + plotH}" fill="${esc(color)}" opacity="0.09" />` : "";
        return `${area}<polyline fill="none" stroke="${esc(color)}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="${pts}" />`;
      }).join("");
      const dots = coords.filter((point) => point !== null)
        .map((c) => {
          const valFmt = Number.isInteger(c.v) ? c.v.toLocaleString() : c.v.toFixed(2);
          return `<g class="svg-pt-group"${pointAttrs(c.index,si)} data-tip-title="${esc(c.lbl)}" data-tip-val="${esc(valFmt)} ${esc(chart.unit)}" data-tip-sub="${esc(s.name)}">
            <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="10" fill="transparent" />
            <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.4" fill="${esc(color)}" stroke="#ffffff" stroke-width="1.5" class="svg-pt" />
          </g>`;
        })
        .join("");
      return `${paths}${dots}`;
    })
    .join("");

  const labelStep = Math.max(1, Math.ceil(labels.length / 7));
  const xTicks = labels
    .map((lbl, i) => {
      if (i % labelStep !== 0 && i !== labels.length - 1) return "";
      const x = padL + i * stepX;
      return `<text x="${x.toFixed(1)}" y="${H - 14}" text-anchor="middle" font-size="10.5" class="svg-axis">${esc(lbl.slice(0, 12))}</text>`;
    })
    .join("");

  const legend =
    chart.series.length > 1
      ? `<div class="chart-legend">${chart.series
          .slice(0, 4)
          .map(
            (s, si) =>
              `<span><i style="background:${esc(s.color || CHART_COLORS[si % CHART_COLORS.length])}"></i>${esc(s.name)}</span>`,
          )
          .join("")}</div>`
      : "";

  return `${legend}<svg viewBox="0 0 ${W} ${H}" class="offline-svg" role="img" aria-label="${esc(chart.title)}">${gridLines}${seriesMarkup}${xTicks}</svg>`;
}

const KIND_LABELS: Record<string, string> = {
  observation: "观察事实",
  interpretation: "分析解读",
  hypothesis: "待验证假设",
  recommendation: "业务建议",
};

export function renderStandaloneReportHtml(
  doc: {
    id: string;
    title: string;
    subtitle: string;
    template: string;
    mode: string;
    createdAt: string;
    summary: string;
    scopes: ReportScopeSummary[];
    sections: ReportSectionData[];
    evidence: ReportEvidenceItem[];
    provenance: Record<string, unknown>;
  },
  options?: { scriptNonce?: string },
): string {
  const lead=doc.sections[0];
  if(lead?.decision)return decisionHtml(doc,lead.decision,lead.evidenceIds);
  const brief = readingBrief(doc);
  const {en} = brief;
  const t = (zh:string,english:string) => en ? english : zh;
  const purpose = readingPurpose(doc.provenance,doc.title);
  const evidenceById = new Map(doc.evidence.map((e) => [e.id, e]));
  const templateLabels: Record<string, string> = {
    industry: t("行业情报简报","Industry brief"),
    commerce: t("电商市场研究报告","Commerce research"),
    social: t("社媒舆情洞察报告","Social listening report"),
    custom: t("自定义研究报告","Custom research"),
  };
  const modeLabels: Record<string, string> = {
    llm_verified: t("AI 归纳已校验","Verified AI summary"),
    partial_llm: t("部分章节 AI 归纳","Partial AI summary"),
    pure_data: t("纯数据统计报告","Data report"),
  };

  const coverage = summarizeReportScopes(doc.scopes);
  const coverageLine = reportCoverageLine(doc.scopes) || doc.subtitle;
  const rangeLabel = coverage.range.from || coverage.range.to ? formatReportWindow(coverage.range) : t("无可用日期","Date unavailable");

  const tocHtml = doc.sections
    .map(
      (sec, i) =>
        `<a href="#sec-${esc(sec.id)}" class="toc-link" data-sec-id="${esc(sec.id)}"><span class="toc-num">${String(i + 1).padStart(2, "0")}</span><span class="toc-text">${esc(sec.narrative?.heading || sec.title)}</span></a>`,
    )
    .join("");

  const sectionsHtml = doc.sections
    .map((sec, idx) => {
      const renderProofs = (points: ReportSectionData["metrics"][number]["population"][], showFirst = false) =>
        points.map((p,i) => {
          if (!p) return "";
          const ids = p.savedEvidenceIds.filter(id => evidenceById.has(id));
          return `<div>${i || showFirst ? esc(p.label) + " " : ""}` + (ids.length ?
            `<button type="button" class="mini-btn" data-ref-ids="${esc(JSON.stringify([p.evidenceId]))}"
              data-open-ev="${esc(ids.join(","))}" data-ev-title="${esc(p.label)}">${t("已存","Saved")} ${ids.length}/${p.total}</button>` :
            `<span class="kpi-sub">${t("已存","Saved")} 0/${p.total}</span>`) + "</div>";
        }).join("");
      const renderKpis = (metrics: ReportSectionData["metrics"]) => metrics.length
        ? `<div class="kpi-grid">${metrics
            .map(
              (m) => `<div class="kpi-card">
                <div class="kpi-label">${esc(m.label)}</div>
                <div class="kpi-val">${esc(m.formatted)}<span class="kpi-unit">${esc(m.unit)}</span></div>
                ${m.denominator ? `<div class="kpi-sub">${esc(m.denominator)}</div>` : ""}
                ${m.note ? `<div class="kpi-sub">${esc(m.note)}</div>` : ""}
                ${renderProofs([m.population,...(m.supporting ?? [])])}
              </div>`,
            )
            .join("")}</div>`
        : "";

      const topicPills = sec.narrative?.topicLabels?.length
        ? `<div class="topic-pills"><span class="topic-pills-lbl">${t("归纳主题：","Topics")}</span>${sec.narrative.topicLabels
            .map(
              (tl) =>
                `<button type="button" class="topic-pill" data-open-ev="${esc(tl.evidenceIds.join(","))}" data-ev-title="${esc(`主题「${tl.label}」关联证据`)}">${esc(tl.label)}</button>`,
            )
            .join("")}</div>`
        : "";

      const resolveChartLabels = (ch: ReportChartSpec): ReportChartSpec => {
        if ((ch.id !== "C_P05_TOPICS" && !ch.id.endsWith("-C_P05_TOPICS")) || !sec.narrative?.topicLabels?.length || !ch.xLabels?.length) return ch;
        const byGroup = new Map(sec.narrative.topicLabels.map((tl) => [tl.groupId, tl.label]));
        const nextLabels = ch.xLabels.map((raw, i) => {
          if (raw.startsWith("其他零散讨论")) return raw;
          const exact = byGroup.get(raw) ?? byGroup.get(`T${i + 1}`) ?? sec.narrative?.topicLabels?.[i]?.label;
          return exact && exact.trim() ? exact.trim() : raw;
        });
        return { ...ch, xLabels: nextLabels };
      };

      const renderCharts = (charts: ReportChartSpec[]) => charts
        .map((rawCh) => {
          const ch = resolveChartLabels(rawCh);
          const points=[...(ch.pointEvidence??[]),...ch.series.flatMap(series=>series.pointEvidence??[])];
          return `<div class="chart-card">
            <div class="chart-hd">
              <div>
                <strong>${esc(ch.title)}</strong>
                <span class="chart-sub">${esc(ch.subtitle || (ch.denominator ? `${t("口径","Scope")} · ${ch.denominator}` : `${t("单位","Unit")} · ${ch.unit}`))}</span>
              </div>
              ${ch.evidenceIds?.length ? `<button type="button" class="mini-btn" data-open-ev="${esc(ch.evidenceIds.join(","))}" data-ev-title="${esc(ch.title)}">${t("本图已保存代表证据","Saved sources")} (${ch.evidenceIds.length})</button>` : ""}
            </div>
            ${renderOfflineSvgChart(ch, en)}
            ${points.some(Boolean) ? `<p class="chart-sub">${t("已存数量 / 该项全部原文。离线仅能打开已保存的摘录。","Saved excerpts / matching items. Only saved excerpts are available offline.")}</p>` : ''}
            ${ch.kind !== "table" && points.some((point) => point?.savedEvidenceIds.length) ? `<details><summary>${t("按数据点查看已保存代表原文","Saved excerpts by data point")}</summary><div class="topic-pills">${points.map((point) => point?.savedEvidenceIds.length
              ? `<button type="button" class="mini-btn" data-open-ev="${esc(point.savedEvidenceIds.join(','))}" data-ref-ids="${esc(JSON.stringify([point.evidenceId]))}" data-ev-title="${esc(`${point.label} · 已保存代表原文 ${point.savedEvidenceIds.length} / 全部文档 ${point.total}`)}">${esc(point.label)}（${point.savedEvidenceIds.length} / ${point.total}）</button>` : '').join('')}</div></details>` : ''}
          </div>`;
        })
        .join("");

      const groups = chapterGroups(sec, doc.evidence, en);
      const resultHtml = groups.map(({group:scope,decision,metrics,charts}) => {
        const answer = decision ? `<div class="decision-question">
          <p class="finding kind-observation" data-finding-kind="observation">${esc(decision.text)}</p>
          <div class="chart-sub">${esc(decision.metric.denominator)}</div>
          ${renderProofs(decision.proofs,true)}
          ${renderCharts([decision.table])}
          ${decision.examples.map(item=>`<blockquote>
            <button type="button" class="mini-btn" data-ref-ids="${esc(JSON.stringify([item.ref]))}" data-open-ev="${esc(item.id)}"
              data-ev-title="${esc(item.label)}">${esc(item.label)} · ${esc(item.id)} ↗</button>
            <p>${esc(item.passage)}</p></blockquote>`).join("")}
          ${decision.check ? `<p><b>${t("下一步","Next")}</b> ${esc(decision.check)}</p>` : ""}
          ${metrics.length || charts.length ? `<strong>${esc(decision.supplement)}</strong>` : ""}
        </div>` : "";
        const content = answer + renderKpis(metrics) + renderCharts(charts);
        if (!scope) return content;
        return `<div class="scope-result"><h3>${esc(scope.sourceLabel)}</h3>
          <p>${scope.sampleCount > 0 ? `${esc(scope.denominatorLabel)} · ${esc(scope.sampleCount.toLocaleString())} · ` : ""}${esc(scope.stateMessage)}</p>
          ${scope.evidenceIds.length ? `<button type="button" class="mini-btn" data-open-ev="${esc(scope.evidenceIds.join(","))}" data-ev-title="${esc(scope.sourceLabel)}">${t("查看来源证据","Source evidence")}</button>` : ""}
          ${content}</div>`;
      }).join("");

      const unique = distinctFindings(sec.narrative?.findings ?? []);
      const remaining = unique.filter(f => !repeatsDecision(f,groups));
      const findings = remaining.length
        ? `<div class="findings">${remaining
            .map((f) => {
              const evChips = [...new Set(f.evidenceIds)]
                .map(eid => {
                  const {refs,sectionId}=findingContext(doc.sections,f,eid,sec.id);
                  return `<button type="button" class="ev-chip" data-open-ev="${esc(eid)}" data-ref-ids="${esc(JSON.stringify(refs))}" data-module="${esc(sectionId)}" data-ev-title="${esc(f.title)}">${esc(eid)}</button>`;
                })
                .join("");
              return `<article class="finding kind-${esc(f.kind)}" data-finding-kind="${esc(f.kind)}">
                <div class="finding-hd">
                  <span class="badge badge-${esc(f.kind)}">${esc(en ? f.kind : KIND_LABELS[f.kind] || f.kind)}</span>
                  <strong>${esc(f.title)}</strong>
                </div>
                <p>${esc(f.text)}</p>
                ${evChips ? `<div class="ev-row"><span>${t("溯源证据：","Sources")}</span>${evChips}</div>` : ""}
              </article>`;
            })
            .join("")}</div>`
        : "";

      const secEvItems = [...new Set(sec.evidenceIds)]
        .map((eid) => evidenceById.get(eid))
        .filter((e): e is ReportEvidenceItem => Boolean(e))
        .slice(0, 6);

      const evAccordion = secEvItems.length
        ? `<details class="ev-details"><summary>${t("本节原文摘录","Chapter excerpts")} (${secEvItems.length})</summary>
            <div class="ev-list">${secEvItems
              .map((ev) => {
                const href = safeUrl(ev.url);
                return `<div class="ev-item" id="ev-${esc(sec.id)}-${esc(ev.id)}">
                  <div class="ev-meta"><b>${esc(ev.id)}</b> · ${esc(evidenceSource(ev))}${ev.publishedAt ? ` · ${esc(ev.publishedAt.slice(0, 16).replace("T", " "))} UTC` : ""}</div>
                  ${ev.title ? `<div class="ev-title">${esc(ev.title)}</div>` : ""}
                  <p class="ev-excerpt">${esc(evidenceExcerpt(ev))}</p>
                  <div class="ev-foot"><span>${esc(ev.reason)}</span>${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${t("查看原文 ↗","Original ↗")}</a>` : ""}</div>
                </div>`;
              })
              .join("")}</div>
          </details>`
        : "";

      const limitations = chapterLimitations(sec.warnings,sec.narrative?.limitations);
      const limHtml = limitations.length
        ? `<div class="lim-box"><b>${t("口径与局限","Limitations")}</b> ${limitations.map((l) => esc(l)).join(t("；"," · "))}</div>`
        : "";

      const summaryHtml = formatSummaryParagraphs(sec.narrative?.summary || sec.stateMessage);
      const isExec = sec.id === "executive_summary";
      const collapsed = isExec && brief.notes.length > 0 || (!groups.some(g => g.decision) && shouldCollapse(sec,doc.provenance.detailLevel === "compact"));
      const duplicate = sameObservations(sec.narrative?.summary ?? "",unique);
      const id = "body-" + esc(sec.id);
      const chapterTag =
        sec.engineSource === "system"
          ? "核心综合"
          : sec.engineSource
              .replace(/^Explore\s+P\d+\s*\([^)]*\)/i, "深度统计分析")
              .replace(/^StoryInsights.*/i, "热点资讯聚类")
              .replace(/^SIFTLINE.*/i, "报告与溯源");

      return `<section class="report-sec ${isExec ? "report-sec--exec" : ""}" id="sec-${esc(sec.id)}" data-sec-id="${esc(sec.id)}" tabindex="-1">
        <div class="sec-top">
          <div>
            <div class="sec-eyebrow">${en?"Chapter "+(idx+1):"第 "+String(idx+1).padStart(2,"0")+" 章 · "+esc(chapterTag)}</div>
            <h2><button type="button" class="chapter-toggle" aria-controls="${id}" aria-expanded="${!collapsed}">${esc(sec.narrative?.heading || sec.title)}</button></h2>
          </div>
          ${sec.evidenceIds.length > 0 ? `<button type="button" class="mini-btn" data-open-ev="${esc(sec.evidenceIds.join(","))}" data-ev-title="${esc(`${sec.title} · 关联原文证据`)}">${t("本节证据","Chapter sources")} (${sec.evidenceIds.length})</button>` : ""}
        </div>
        ${(sec.sourceChecks??[]).map(({text,proofs,expected})=>`<div class="sec-summary"><strong>${t("跨来源核查","Source comparison")} · </strong>${esc(text)}
          ${expected!==undefined && expected>proofs.length ? `<small>${t("部分来源未保存对应摘录。","Some excerpts were unavailable.")}</small>` : ""}
          ${proofs.map(p=>`<button type="button" class="mini-btn" data-open-ev="${esc(p.ids.join(","))}" data-ref-ids="${esc(JSON.stringify([p.evidenceId]))}" data-ev-title="${esc(p.summary)}">${esc(p.summary)} · ${t("已存","Saved")} ${p.ids.length}${p.total ? "/"+esc(p.total) : ""}</button>`).join("")}</div>`).join("")}
        <div id="${id}" class="chapter-body"${collapsed ? " hidden" : ""}>
        ${duplicate ? "" : `<div class="sec-summary ${isExec ? "sec-summary--callout" : ""}">${summaryHtml}</div>`}
        ${topicPills}
        ${resultHtml}
        ${findings}
        ${evAccordion}
        ${limHtml}
        ${sec.method ? `<p class="print-method">${t("方法与口径","Method")} · ${esc(sec.method)}</p>` : ""}
        <div class="chapter-links">
          ${sec.method ? `<details><summary>${t("方法与口径","Method")}</summary>${esc(sec.method)}</details>` : ""}
          ${doc.sections[idx+1] ? `<a class="chapter-jump" href="#sec-${esc(doc.sections[idx+1].id)}">${t("下一章","Next")} · ${esc(doc.sections[idx+1].narrative?.heading||doc.sections[idx+1].title)} →</a>` : ""}
          <a href="#top">${t("回到报告开头","Back to top")} ↑</a>
        </div></div>
      </section>`;
    })
    .join("");

  const scopesTable = doc.scopes
    .map(
      (s) => `<tr>
        <td><code>${esc(s.id)}</code></td>
        <td>${esc(s.sourceLabel)}</td>
        <td>${esc(s.query || t("全范围","Full scope"))}</td>
        <td ${sortAttributes(s.range.from ?? "—")}>${esc(s.range.from?.slice(0, 10) || "—")} ~ ${esc(s.range.to?.slice(0, 10) || "—")}</td>
        <td ${sortAttributes(s.matchedCount ?? "—")}>${esc(s.matchedCount ?? t("未计算","Not calculated"))} ${esc(s.matchedUnit)}</td>
        <td ${sortAttributes(s.analyzedCount)}>${esc(s.analyzedCount.toLocaleString())} ${esc(s.analyzedUnit)}</td>
        <td><code>${esc(s.dataVersion)}</code></td>
      </tr>`,
    )
    .join("");

  const safeEvidencePayload = safeJsonForScriptTag(
    doc.evidence.map((ev) => ({
      id: ev.id,
      documentId: ev.documentId,
      threadId: ev.threadId ?? null,
      platform: ev.platform,
      sourceLabel: evidenceSource(ev),
      community: ev.community ?? "",
      publishedAt: ev.publishedAt ? ev.publishedAt.slice(0, 16).replace("T", " ") + " UTC" : "",
      title: ev.title,
      excerpt: evidenceExcerpt(ev),
      reason: ev.reason,
      uses:ev.uses?.map(({evidenceId,moduleId,label,reason,passage}) => ({evidenceId,moduleId,label,reason,passage})),
      url: safeUrl(ev.url),
      urlReason: ev.urlReason ?? null,
    })),
  );

  const plainExecSummary = safeJsonForScriptTag(
    `${doc.title}\n${coverageLine}\n\n${brief.executive?.narrative?.summary || doc.summary}`,
  );

  return `<!doctype html>
<html lang="${en ? "en" : "zh-CN"}" data-theme="light">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(doc.title)} · SIFTLINE 研究报告</title>
<style>
  :root {
    --bg:#f4f6f4; --card:#ffffff; --card-alt:#f8f9f7; --ink:#20271f; --ink-2:#3a443c; --muted:#59645c;
    --line:#dce2dd; --teal:#1f7471; --teal-dark:#175754; --teal-soft:#e6f3f2; --teal-border:#b8dbd7;
    --warn-bg:#fdf3e1; --warn-border:#f3d19e; --warn-ink:#9a5b10; --shadow:0 1px 3px rgba(32,39,31,.04);
  }
  html[data-theme="sepia"] {
    --bg:#f5f1e8; --card:#fcf9f2; --card-alt:#f4efe3; --ink:#292524; --ink-2:#44403c; --muted:#78716c;
    --line:#e6dec8; --teal:#1f7471; --teal-dark:#175754; --teal-soft:#e8f5f1; --teal-border:#a7d9cc;
  }
  html[data-theme="dark"] {
    --bg:#151b14; --card:#1b221a; --card-alt:#232c22; --ink:#f1f5f1; --ink-2:#cfd6cf; --muted:#97a298;
    --line:#2f3a2e; --teal:#4fd1c5; --teal-dark:#2dd4bf; --teal-soft:rgba(79,209,197,.12); --teal-border:rgba(79,209,197,.35);
    --warn-bg:rgba(245,158,11,.12); --warn-border:rgba(245,158,11,.35); --warn-ink:#fcd34d;
  }
  * { box-sizing:border-box; }
  html { scroll-behavior:smooth; }
  body { margin:0; font-family:'Inter','Noto Sans SC','Microsoft YaHei',-apple-system,BlinkMacSystemFont,sans-serif; background:var(--bg); color:var(--ink); font-size:16px; line-height:1.8; -webkit-font-smoothing:antialiased; }
  #read-progress { position:fixed; top:0; left:0; height:3px; width:0; background:var(--teal); z-index:100; transition:width .12s linear; }
  .layout { display:grid; grid-template-columns:256px minmax(0,1fr); max-width:1280px; margin:0 auto; gap:28px; padding:24px; }
  .toc { position:sticky; top:18px; align-self:start; background:var(--card); border:1px solid var(--line); border-radius:8px; padding:16px; max-height:calc(100vh - 36px); overflow-y:auto; }
  .toc-toggle { display:none; width:100%; justify-content:space-between; align-items:center; padding:8px 12px; border:1px solid var(--line); border-radius:6px; background:var(--card-alt); color:var(--ink); font-size:13px; font-weight:600; cursor:pointer; margin-bottom:8px; }
  .toc h3 { margin:0 0 10px; font-size:12px; letter-spacing:.06em; color:var(--muted); font-weight:600; }
  .toc-link { display:flex; gap:8px; padding:6px 9px; border-radius:6px; text-decoration:none; color:var(--ink-2); font-size:13px; transition:background-color .14s, color .14s; align-items:baseline; overflow-wrap:anywhere; }
  .scope-result { min-width:0; margin:14px 0; }
  .toc-link:hover { background:var(--teal-soft); color:var(--teal); }
  .toc-link.is-active { background:var(--teal-soft); color:var(--teal-dark); font-weight:600; border-left:3px solid var(--teal); padding-left:6px; }
  .toc-num { font-family:'JetBrains Mono',ui-monospace,monospace; color:var(--teal); font-weight:650; font-size:12px; flex-shrink:0; }
  .toc-text { line-height:1.4; }
  .toc-actions { border-top:1px solid var(--line); margin-top:14px; padding-top:12px; display:grid; gap:7px; }
  .tool-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:34px; padding:0 12px; border-radius:6px; border:1px solid var(--line); background:var(--card); color:var(--ink); font-size:13px; font-weight:500; cursor:pointer; transition:all .14s; }
  .tool-btn:hover { border-color:var(--teal); color:var(--teal); background:var(--teal-soft); }
  .tool-btn--primary { background:var(--ink); color:#fff; border-color:var(--ink); }
  .tool-btn--primary:hover { background:var(--teal-dark); border-color:var(--teal-dark); color:#fff; }
  .theme-row { display:grid; grid-template-columns:repeat(3,1fr); gap:4px; }
  .theme-row button { padding:5px 4px; font-size:12px; border-radius:4px; border:1px solid var(--line); background:var(--card-alt); color:var(--muted); cursor:pointer; }
  .theme-row button.on { background:var(--teal-soft); color:var(--teal-dark); border-color:var(--teal-border); font-weight:600; }
  .paper { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:36px 44px; min-width:0; max-width:960px; }
  .hero { border-bottom:2px solid var(--ink); padding-bottom:18px; margin-bottom:20px; }
  .hero-band { padding:0; }
  .hero-tags { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px; }
  .tag { font-size:12px; padding:2px 8px; border-radius:4px; background:var(--card-alt); color:var(--ink-2); border:1px solid var(--line); font-weight:500; }
  .hero h1 { margin:0 0 8px; font-size:32px; font-weight:700; line-height:1.35; letter-spacing:-.015em; }
  .hero-sub { margin:0 0 8px; color:var(--ink-2); font-size:15px; line-height:1.65; }
  [hidden] { display:none !important; }
  #copy-fallback { width:100%; color:var(--ink); background:var(--card); }
  .hero-scope-line summary { color:var(--teal-dark); cursor:pointer; }
  .hero-scope-line { margin:0; font-size:13px; color:var(--muted); line-height:1.6; }
  .hero-kpis { display:flex; flex-wrap:wrap; gap:16px; margin-top:12px; padding-top:10px; border-top:1px solid var(--line); font-size:13px; color:var(--ink-2); }
  .hero-kpi { display:inline-flex; align-items:baseline; gap:6px; }
  .hero-kpi small { font-size:12px; color:var(--muted); }
  .hero-kpi strong { font-size:14px; color:var(--ink); font-variant-numeric:tabular-nums; }
  .filter-bar { position:sticky; top:0; z-index:20; background:var(--card); border-bottom:1px solid var(--line); padding:12px 0; margin-bottom:18px; display:flex; gap:10px; flex-wrap:wrap; align-items:center; justify-content:space-between; }
  .filter-pills { display:flex; gap:6px; flex-wrap:wrap; }
  .fpill { padding:5px 11px; border-radius:99px; border:1px solid var(--line); background:var(--card-alt); color:var(--ink-2); font-size:12px; cursor:pointer; transition:all .15s; }
  .fpill:hover { border-color:var(--teal); }
  .fpill.on { background:var(--teal); color:#fff; border-color:var(--teal); font-weight:600; }
  .search-box { display:flex; align-items:center; gap:6px; border:1px solid var(--line); border-radius:8px; padding:4px 10px; background:var(--card-alt); min-width:210px; }
  .search-box input { border:0; background:transparent; outline:none; color:var(--ink); font-size:12.5px; width:100%; }
  .search-count { font-size:11px; color:var(--muted); white-space:nowrap; }
  .report-sec { padding:24px 0; border-bottom:1px solid var(--line); scroll-margin-top:64px; }
  .sec-top { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; margin-bottom:10px; }
  .sec-eyebrow { font-size:11px; color:var(--teal); font-weight:700; letter-spacing:.08em; text-transform:uppercase; }
  .report-sec h2 { margin:4px 0 0; font-size:21px; line-height:1.35; }
  .sec-summary { font-size:15px; color:var(--ink-2); margin:0 0 16px; max-width:74ch; }
  .sec-summary p { margin:0 0 10px; }
  .sec-summary p:last-child { margin-bottom:0; }
  .sec-summary--callout { background:var(--teal-soft); border-left:4px solid var(--teal); padding:16px 20px; border-radius:0 12px 12px 0; color:var(--ink); font-size:15.5px; }
  .topic-pills { display:flex; gap:6px; flex-wrap:wrap; align-items:center; margin-bottom:14px; }
  .topic-pills-lbl { font-size:12px; color:var(--muted); font-weight:600; }
  .topic-pill { padding:4px 10px; border-radius:99px; border:1px solid var(--teal-border); background:var(--teal-soft); color:var(--teal); font-size:12px; font-weight:600; cursor:pointer; }
  .kpi-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:12px; margin:14px 0 18px; }
  .kpi-card { background:var(--card-alt); border:1px solid var(--line); border-top:3px solid var(--teal); border-radius:10px; padding:12px 15px; }
  .kpi-label { font-size:12px; color:var(--muted); }
  .kpi-val { font-size:22px; font-weight:750; color:var(--ink); margin-top:3px; font-variant-numeric:tabular-nums; }
  .kpi-unit { font-size:12px; font-weight:500; color:var(--muted); margin-left:4px; }
  .kpi-sub { font-size:11px; color:var(--muted); margin-top:3px; }
  .chart-card { border:1px solid var(--line); border-radius:12px; padding:16px 18px; margin:14px 0; background:var(--card); }
  .chart-hd { display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:10px; }
  .chart-hd strong { font-size:14px; display:block; }
  .chart-sub { font-size:11.5px; color:var(--muted); }
  .chart-legend { display:flex; gap:14px; flex-wrap:wrap; font-size:11.5px; color:var(--muted); margin-bottom:6px; }
  .chart-legend i { display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:5px; vertical-align:-1px; }
  .offline-svg { width:100%; height:auto; display:block; overflow:visible; }
  .svg-lbl { fill:var(--ink-2); }
  .svg-val { fill:var(--ink); font-family:ui-monospace,SFMono-Regular,monospace; }
  .svg-track { fill:var(--card-alt); }
  .svg-bar { opacity:.9; transition:opacity .15s, filter .15s; cursor:pointer; }
  .svg-bar-row:hover .svg-bar { opacity:1; filter:brightness(1.08); }
  .svg-bar-row:hover .svg-hit { fill:var(--teal-soft); }
  .svg-grid { stroke:var(--line); }
  .svg-axis { fill:var(--muted); }
  .svg-pt { transition:r .15s; cursor:pointer; }
  .svg-pt-group:hover .svg-pt { r:5.5; }
  .mini-btn { padding:4px 10px; border-radius:7px; border:1px solid var(--line); background:var(--card-alt); color:var(--teal); font-size:11.5px; font-weight:600; cursor:pointer; }
  .mini-btn:hover { background:var(--teal-soft); border-color:var(--teal-border); }
  .findings { display:grid; gap:12px; margin:14px 0; }
  .finding { border:1px solid var(--line); border-left:4px solid var(--teal); border-radius:10px; padding:13px 16px; background:var(--card-alt); transition:transform .12s, box-shadow .12s; }
  .finding:hover { box-shadow:0 3px 12px rgba(15,23,42,.06); }
  .finding.kind-interpretation { border-left-color:#2563eb; }
  .finding.kind-hypothesis { border-left-color:#d97706; }
  .finding.kind-recommendation { border-left-color:#7c3aed; }
  .finding.is-hidden { display:none; }
  .finding-hd { display:flex; align-items:center; gap:9px; margin-bottom:6px; flex-wrap:wrap; }
  .finding-hd strong { font-size:14.5px; color:var(--ink); }
  .badge { font-size:11px; padding:2px 8px; border-radius:5px; font-weight:650; }
  .badge-observation { background:var(--teal-soft); color:var(--teal); }
  .badge-interpretation { background:rgba(37,99,235,.12); color:#2563eb; }
  .badge-hypothesis { background:rgba(217,119,6,.14); color:#b45309; }
  .badge-recommendation { background:rgba(124,58,237,.12); color:#7c3aed; }
  .finding p { margin:0; font-size:14px; color:var(--ink-2); line-height:1.7; }
  .ev-row { margin-top:8px; font-size:11.5px; color:var(--muted); display:flex; gap:6px; flex-wrap:wrap; align-items:center; }
  .ev-chip { display:inline-block; padding:2px 8px; border-radius:5px; background:var(--teal-soft); color:var(--teal); border:1px solid var(--teal-border); font-family:ui-monospace,SFMono-Regular,monospace; font-size:11px; font-weight:650; cursor:pointer; }
  .ev-chip:hover { background:var(--teal); color:#fff; }
  .ev-details { margin-top:14px; border:1px solid var(--line); border-radius:10px; padding:10px 14px; background:var(--card-alt); }
  .ev-details summary { cursor:pointer; font-size:13px; font-weight:650; color:var(--teal); }
  .ev-list { display:grid; gap:10px; margin-top:10px; }
  .ev-item { background:var(--card); border:1px solid var(--line); border-radius:9px; padding:12px 14px; font-size:13px; }
  .ev-meta { font-size:11.5px; color:var(--muted); margin-bottom:4px; }
  .ev-title { font-weight:650; margin-bottom:4px; color:var(--ink); }
  .ev-excerpt { margin:0 0 6px; color:var(--ink-2); white-space:pre-wrap; line-height:1.6; }
  .ev-foot { display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap; font-size:11.5px; color:var(--muted); }
  .ev-foot a { color:var(--teal); font-weight:600; }
  .lim-box { margin-top:12px; padding:10px 14px; background:var(--warn-bg); border:1px solid var(--warn-border); border-radius:9px; font-size:12.5px; color:var(--warn-ink); }
  .table-wrap { overflow-x:auto; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { border-bottom:1px solid var(--line); padding:8px 10px; text-align:left; }
  th { background:var(--card-alt); font-weight:650; color:var(--ink); cursor:pointer; user-select:none; white-space:nowrap; }
  th:hover { color:var(--teal); }
  .sort-ind { opacity:.45; font-size:10px; margin-left:3px; }
  .footer-note { margin-top:18px; font-size:12px; color:var(--muted); }
  #svg-tooltip { position:fixed; pointer-events:none; z-index:90; opacity:0; transition:opacity .12s; background:rgba(15,23,42,.94); color:#f8fafc; padding:8px 12px; border-radius:8px; font-size:12px; box-shadow:0 8px 24px rgba(0,0,0,.22); max-width:280px; }
  #svg-tooltip b { display:block; font-size:13px; color:#5eead4; margin-top:2px; font-family:ui-monospace,SFMono-Regular,monospace; }
  #svg-tooltip small { display:block; color:#cbd5e1; margin-top:2px; font-size:11px; }
  .drawer-backdrop { position:fixed; inset:0; background:rgba(15,23,42,.42); z-index:80; display:none; justify-content:flex-end; }
  .drawer-backdrop.open { display:flex; }
  .drawer { width:min(540px,94vw); height:100%; background:var(--card); color:var(--ink); box-shadow:-8px 0 32px rgba(0,0,0,.22); display:flex; flex-direction:column; }
  .drawer-hd { padding:16px 20px; border-bottom:1px solid var(--line); display:flex; justify-content:space-between; align-items:center; gap:10px; }
  .drawer-hd strong { font-size:15px; }
  .drawer-search { padding:10px 18px; border-bottom:1px solid var(--line); background:var(--card-alt); display:flex; gap:8px; }
  .drawer-search input { min-width:0; flex:1; padding:6px 10px; border-radius:7px; border:1px solid var(--line); background:var(--card); color:var(--ink); font-size:12.5px; }
  .drawer-bd { flex:1; overflow-y:auto; padding:16px 18px; display:grid; gap:10px; align-content:start; }
  #toast { position:fixed; bottom:22px; right:22px; z-index:95; background:var(--ink); color:var(--card); padding:9px 15px; border-radius:9px; font-size:12.5px; opacity:0; transform:translateY(8px); transition:all .2s; pointer-events:none; }
  #toast.show { opacity:1; transform:translateY(0); }
  mark.hl { background:#fef08a; color:#0f172a; padding:0 2px; border-radius:3px; }
  .report-sec.is-search-hidden { display:none; }
  .search-empty { margin:12px 0; padding:12px 16px; border:1px solid var(--line); border-radius:6px; background:var(--card-alt); font-size:13px; color:var(--muted); display:none; align-items:center; justify-content:space-between; gap:10px; }
  .search-empty.show { display:flex; }
  @media (max-width: 960px) {
    .layout { grid-template-columns:1fr; padding:14px; gap:14px; }
    .toc { position:static; max-height:none; padding:12px; }
    .toc-toggle { display:flex; }
    .toc-body.is-collapsed { display:none; }
    .paper { padding:20px 16px; }
    .hero h1 { font-size:24px; }
  }
  @media print {
    #read-progress, .toc, .filter-bar, .mini-btn, .drawer-backdrop, #svg-tooltip, #toast, .search-empty { display:none !important; }
    .layout { display:block; padding:0; max-width:none; }
    .paper { border:0; box-shadow:none; padding:0; max-width:none; }
    .finding.is-hidden, .report-sec.is-search-hidden { display:block !important; }
    h2, h3 { break-after:avoid; }
    .chart-card, .ev-item { break-inside:avoid; }
    details.ev-details { display:block; }
  }
${readerStyles}
</style>
</head>
<body id="top">
<div id="read-progress" aria-hidden="true"></div>
<div class="layout">
  <aside class="toc">
    <button type="button" class="toc-toggle" id="toc-mobile-toggle" aria-expanded="false">
      <span>${t("目录和阅读工具","Contents and tools")} · ${doc.sections.length}</span>
      <span>${t("展开 / 收起","Show / hide")}</span>
    </button>
    <div class="toc-body is-collapsed" id="toc-body">
      <h3>${t("报告目录 · CONTENTS","Contents")}</h3>
      <nav id="toc-nav">${tocHtml}<a class="toc-link" href="#sec-scope-table" data-sec-id="scope-table">${t("数据范围快照","Data scopes")}</a></nav>
      <div class="toc-actions">
        <div class="theme-row" role="group" aria-label="${t("阅读主题","Reading theme")}">
          <button type="button" data-set-theme="light" aria-pressed="true" class="on">${t("浅色","Light")}</button>
          <button type="button" data-set-theme="sepia" aria-pressed="false">${t("纸感","Paper")}</button>
          <button type="button" data-set-theme="dark" aria-pressed="false">${t("深色","Dark")}</button>
        </div>
        <button type="button" class="tool-btn tool-btn--primary" id="btn-all-ev">${t("查看全部证据","All sources")}（${doc.evidence.length}）</button>
        <button type="button" class="tool-btn" id="btn-copy-summary">${t("复制核心摘要","Copy summary")}</button>
        <textarea hidden id="copy-fallback" aria-label="${t("可复制的报告摘要","Report summary")}" readonly rows="6"></textarea>
        <button type="button" class="tool-btn" id="btn-toggle-ev">${t("展开 / 收起","Show / hide")}内联证据</button>
        <button type="button" class="tool-btn" id="btn-print">${t("打印完整报告 / 导出 PDF","Print full report / PDF")}</button>
      </div>
    </div>
  </aside>

  <main class="paper">
    <header class="hero">
      <div class="hero-band">
        <div class="hero-tags">
          <span class="tag">${esc(templateLabels[doc.template] || doc.template)}</span>
          <span class="tag">${esc(modeLabels[doc.mode] || doc.mode)}</span>
          <span class="tag">${t("生成于","Generated")} ${esc(doc.createdAt.slice(0, 16).replace("T", " "))} UTC</span>
        </div>
        ${doc.provenance?.atlasStudyId ? '<h1>'+esc(doc.sections.find(section=>section.id==='executive_summary')?.title||doc.title)+'</h1><p>'+esc(doc.title)+'</p>'+ (doc.sections.some(s=>s.id==='atlas_review')?'<p role="note"><strong>'+t('待复核','Review required')+' · '+esc(doc.sections.find(s=>s.id==='atlas_review')?.narrative?.summary||'')+'</strong></p>':'')+'<p class="lead">'+esc(brief.executive?.narrative?.summary||doc.summary)+'</p>':'<h1>'+esc(doc.title)+'</h1>'}
        ${purpose ? `<p class="hero-purpose">${esc(purpose)}</p>` : ""}
        <p class="hero-sub">${esc(coverageLine || doc.summary)}</p>
        <details class="hero-scope-line">
          <summary>${esc(rangeLabel)} · ${doc.sections.length} ${t("章",doc.sections.length===1?"chapter":"chapters")} · ${doc.evidence.length} ${t("条原文快照",doc.evidence.length===1?"saved source":"saved sources")} · ${t("研究范围","Scope")}</summary>
          <ul>${doc.scopes.map((s) => `<li>${esc(s.sourceLabel)} · ${esc(s.analyzedCount)} ${esc(s.analyzedUnit)}
            ${s.range.from || s.range.to ? ` · ${esc(formatReportWindow(s.range))}` : ""}
            ${s.requestedWindow && (s.requestedWindow.from || s.requestedWindow.to) ? `<div>${t("研究窗口（截止不含）","Research window (exclusive end)")} ${esc(formatReportWindow(s.requestedWindow))}</div>` : ""}</li>`).join("")}</ul>
        </details>
      </div>
    </header>

    ${doc.sections.flatMap(s=>s.accounts??[]).map(({review,scopeId})=>{
      review=scopedConsumer(review);
 const view=readConsumer(review);
      return '<section class="decision-brief"><h2>'+esc(doc.scopes.find(s=>s.id===scopeId)?.sourceLabel)+' · '+esc(view.headline)+'</h2><p>'+esc(view.detail)+' '+esc(view.note)+'</p>'+(view.plan?'<h3>'+esc(view.plan.target)+'</h3><p>'+esc(view.plan.evidence)+' '+esc(view.plan.action)+'。'+esc(view.plan.decision)+'</p>':'')+
        review.examples.map(e=>'<article><strong>'+esc([actions[e.kind],e.product,e.day].filter(Boolean).join(' · '))+'</strong><blockquote>'+esc(e.quote)+'</blockquote><p>建议验证 · '+esc((topics[e.topic]??topics.other)[1])+'</p><button class="mini-btn" data-open-ev="'+esc(e.saved?.join(','))+'">核对证据 '+esc(e.saved?.join(', '))+'</button></article>').join('')+'</section>';
    }).join('')}
    ${briefHtml(brief)}
    <div class="filter-bar" role="region" aria-label="${t("结论筛选与检索","Search and filter")}">
      <div class="filter-pills" id="kind-filters">
        <button type="button" class="fpill on" data-kind="all">${t("全部观点","All findings")}</button>
        <button type="button" class="fpill" data-kind="observation">${t("观察事实","Observations")}</button>
        <button type="button" class="fpill" data-kind="interpretation">${t("分析解读","Interpretations")}</button>
        <button type="button" class="fpill" data-kind="hypothesis">${t("待验证假设","Hypotheses")}</button>
        <button type="button" class="fpill" data-kind="recommendation">${t("业务建议","Recommendations")}</button>
      </div>
      <div class="search-box">
        <input type="search" id="report-search" placeholder="${t("筛选报告观点与关键词…","Search report…")}" aria-label="${t("筛选报告观点","Search report")}" />
        <span class="search-count" id="search-count" aria-live="polite"></span>
        <button type="button" class="tool-btn" id="clear-filter" hidden>${t("清空筛选","Clear filters")}</button>
      </div>
    </div>

    ${sectionsHtml}

    <section class="report-sec" id="sec-scope-table" data-sec-id="scope-table" tabindex="-1">
      <div class="sec-eyebrow">PROVENANCE &amp; DATA SCOPES</div>
      <h2>${t("数据范围快照","Data scopes")}</h2>
      <div class="table-wrap"${scopesTable ? "" : " hidden"}>
        <table class="sortable-table">
          <thead><tr><th>${t("范围ID","Scope ID")}</th><th>${t("资料来源","Source")}</th><th>${t("检索条件","Query")}</th><th>${t("实际时间覆盖","Coverage")}</th><th>${t("匹配规模","Matched")}</th><th>${t("有效分析量","Analyzed")}</th><th>${t("数据版本","Version")}</th></tr></thead>
          <tbody>${scopesTable}</tbody>
        </table>
      </div>
      ${scopesTable ? "" : `<p>${t("未保存独立范围记录。","No separate scope records were saved.")}</p>`}
      <p class="footer-note">SIFTLINE · ${esc(doc.id)} · ${esc(String(doc.provenance.model ?? modeLabels[doc.mode] ?? doc.mode))} · ${t("本文件为离线交互研究报告快照，断网可直接查看图表提示、筛选观点与检索证据。","Offline report. Charts, filters and saved excerpts work without a network connection.")}</p>
    </section>
  </main>
</div>

<div id="svg-tooltip" role="tooltip"></div>
<div id="toast" role="status" aria-live="polite"></div>

<div class="drawer-backdrop" id="ev-drawer" role="dialog" aria-modal="true" aria-label="${t("原文证据抽屉","Evidence panel")}">
  <div class="drawer">
    <div class="drawer-hd">
      <div>
        <div class="sec-eyebrow">${t("EVIDENCE SNAPSHOT · 原文证据快照","Evidence snapshot")}</div>
        <strong id="drawer-title">${t("原文证据","Source evidence")}</strong>
      </div>
      <button type="button" class="tool-btn" id="drawer-close">${t("关闭 ✕","Close ✕")}</button>
    </div>
    <div class="drawer-search">
      <input type="search" id="drawer-filter" aria-label="${t("搜索证据快照","Search snapshots")}" placeholder="${t("在当前证据中搜索关键词或社区…","Search text or community…")}" />
      <button type="button" class="tool-btn" id="drawer-show-all">${t("全部","All")} (${doc.evidence.length})</button>
    </div>
    <div class="drawer-sources">
      <select id="drawer-source" aria-label="${t("按来源筛选快照","Filter snapshots by source")}"></select>
      <span id="drawer-count" role="status"></span>
    </div>
    <div class="drawer-bd" id="drawer-body"></div>
  </div>
</div>

<script type="application/json" id="siftline-evidence-data">${safeEvidencePayload}</script>
<script type="application/json" id="siftline-summary-text">${plainExecSummary}</script>
<script${options?.scriptNonce ? ` nonce="${esc(options.scriptNonce)}"` : ""}>
(function(){
  const evidenceList = JSON.parse(document.getElementById('siftline-evidence-data').textContent || '[]');
  const summaryText = JSON.parse(document.getElementById('siftline-summary-text').textContent || '""');
  const evMap = new Map(evidenceList.map(e => [e.id, e]));

  function showToast(msg){
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // 1. Reading progress bar + Scrollspy active TOC
  const prog = document.getElementById('read-progress');
  const tocLinks = Array.from(document.querySelectorAll('.toc-link'));
  const secNodes = Array.from(document.querySelectorAll('.report-sec[data-sec-id]'));
  function onScroll(){
    const h = document.documentElement.scrollHeight - window.innerHeight;
    prog.style.width = h > 0 ? Math.min(100, Math.max(0, (window.scrollY / h) * 100)) + '%' : '0%';
    let activeId = secNodes[0]?.dataset.secId || '';
    for (const s of secNodes) {
      if (!s.classList.contains('is-search-hidden') && s.getBoundingClientRect().top <= 130) activeId = s.dataset.secId;
    }
    tocLinks.forEach(a => a.classList.toggle('is-active', a.dataset.secId === activeId));
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // 2. Theme switcher
  document.querySelectorAll('[data-set-theme]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.documentElement.setAttribute('data-theme', btn.dataset.setTheme);
      document.querySelectorAll('[data-set-theme]').forEach(b => {
        b.classList.toggle('on', b === btn);
        b.setAttribute('aria-pressed',String(b===btn));
      });
    });
  });

  document.getElementById('btn-print').addEventListener('click',()=>window.print());
  // 3. Copy Executive Summary
  document.getElementById('btn-copy-summary').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(summaryText);
      showToast('${t("已复制核心研究摘要到剪贴板","Summary copied")}');
    } catch {
      const field = document.getElementById('copy-fallback');
      field.hidden = false;
      field.value = summaryText;
      field.focus();
      field.select();
      showToast('${t("浏览器无法访问剪贴板，已选中摘要，请手动复制","Copy the selected summary manually")}');
    }
  });

  // 4. Toggle all inline evidence accordions
  let evExpanded = false;
  document.getElementById('btn-toggle-ev').addEventListener('click', () => {
    evExpanded = !evExpanded;
    document.querySelectorAll('details.ev-details').forEach(d => { d.open = evExpanded; });
    showToast(evExpanded ? '${t("已展开全部章节原文证据","Excerpts shown")}' : '${t("已收起内联原文证据","Excerpts hidden")}');
  });

  // 5. Finding kind filter + full-report keyword search (F05) + mobile TOC toggle (G02)
  const tocToggleBtn = document.getElementById('toc-mobile-toggle');
  const tocBody = document.getElementById('toc-body');
  if (tocToggleBtn && tocBody) {
    tocToggleBtn.addEventListener('click', () => {
      const collapsed = tocBody.classList.toggle('is-collapsed');
      tocToggleBtn.setAttribute('aria-expanded', String(!collapsed));
    });
  }
  const chapters = Array.from(document.querySelectorAll('.chapter-toggle'));
  function reveal(chapter, visible) {
    const control = chapter.querySelector('.chapter-toggle');
    if (!control) return;
    control.setAttribute('aria-expanded', String(visible));
    document.getElementById(control.getAttribute('aria-controls')).hidden = !visible;
  }
  chapters.forEach(btn => {
    btn.dataset.fold = btn.getAttribute('aria-expanded');
    btn.addEventListener('click', () => {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.dataset.fold = String(open);
      reveal(btn.closest('section'),open);
    });
  });
  function jumpChapter(hash) {
    if (!hash.startsWith('#sec-')) return;
    const target = document.getElementById(hash.slice(1));
    if (!target) return;
    const btn = target.querySelector('.chapter-toggle');
    if (btn) btn.dataset.fold='true';
    reveal(target,true);
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  }
  window.addEventListener('hashchange',()=>jumpChapter(location.hash));
  document.getElementById('btn-toggle-ev').addEventListener('click',()=>{
    if(evExpanded) document.querySelectorAll('.ev-details').forEach(d=>reveal(d.closest('section'),true));
  });
  const brief = document.querySelector('.decision-brief');
  let activeKind = 'all';
  let searchQ = '';
  const findings = Array.from(document.querySelectorAll('.finding[data-finding-kind]'));
  const reportSecs = Array.from(document.querySelectorAll('.report-sec'));
  const countEl = document.getElementById('search-count');
  function applyFilters(){
    let shownFindings = 0;
    let shownSecs = 0;
    const q = searchQ.trim().toLowerCase();
    findings.forEach(el => {
      const kindOk = activeKind === 'all' || el.dataset.findingKind === activeKind;
      const textOk = !q || el.textContent.toLowerCase().includes(q);
      const vis = kindOk && textOk;
      el.classList.toggle('is-hidden', !vis);
      if (vis) shownFindings++;
    });
    if (brief) brief.hidden = Boolean(q || activeKind !== 'all');
    reportSecs.forEach(sec => {
      const hit = activeKind !== 'all' ? Boolean(sec.querySelector('.finding:not(.is-hidden)')) :
        !q || sec.textContent.toLowerCase().includes(q);
      sec.classList.toggle('is-search-hidden', !hit);
      const button = sec.querySelector('.chapter-toggle');
      if (button) reveal(sec,Boolean(q || activeKind !== 'all') || button.dataset.fold === 'true');
      if (hit) shownSecs++;
    });
    document.getElementById('clear-filter').hidden = activeKind === 'all' && !q;
    onScroll();
    if (activeKind !== 'all' || q) {
      const parts = [];
      if (q) parts.push(shownSecs + '/' + reportSecs.length + ' ${t("章","chapters")}');
      if (activeKind !== 'all') parts.push(shownFindings + '/' + findings.length + ' ${t("条观点","findings")}');
      countEl.textContent = parts.join(' · ') || '0 命中';
    } else {
      countEl.textContent = '';
    }
  }
  const kindButtons = Array.from(document.querySelectorAll('#kind-filters .fpill'));
  function changeKind(value) {
    activeKind = value;
    kindButtons.forEach(btn => {
      btn.classList.toggle('on', btn.dataset.kind === activeKind);
      btn.setAttribute('aria-pressed', String(btn.dataset.kind === activeKind));
    });
    applyFilters();
  }
  kindButtons.forEach(btn => btn.addEventListener('click', () => changeKind(btn.dataset.kind)));
  const search = document.getElementById('report-search');
  search.addEventListener('input', e => {
    searchQ = e.target.value || '';
    applyFilters();
  });
  function resetFilters() {
    search.value = searchQ = '';
    changeKind('all');
  }
  document.getElementById('clear-filter').addEventListener('click', resetFilters);
  document.querySelectorAll('.toc-link, .chapter-jump').forEach(link => link.addEventListener('click', () => {
    resetFilters();
    jumpChapter(link.hash);
    if (tocBody && tocToggleBtn && getComputedStyle(tocToggleBtn).display !== 'none') {
      tocBody.classList.add('is-collapsed');
      tocToggleBtn.setAttribute('aria-expanded', 'false');
    }
  }));
  changeKind('all');
  jumpChapter(location.hash);
  // 6. Interactive SVG hover tooltips
  const tip = document.getElementById('svg-tooltip');
  document.querySelectorAll('[data-tip-title]').forEach(el => {
    const showTip = (e) => {
      tip.textContent = '';
      const t = document.createElement('div'); t.textContent = el.dataset.tipTitle || '';
      const v = document.createElement('b'); v.textContent = el.dataset.tipVal || '';
      const s = document.createElement('small'); s.textContent = el.dataset.tipSub || '';
      tip.append(t, v, s);
      if (e) {
        const x = Math.min(window.innerWidth - 290, e.clientX + 14);
        const y = Math.max(10, e.clientY - 46);
        tip.style.left = x + 'px';
        tip.style.top = y + 'px';
      }
      tip.style.opacity = '1';
    };
    el.addEventListener('pointerenter', showTip);
    el.addEventListener('mouseenter', showTip);
    el.addEventListener('mousemove', showTip);
    el.addEventListener('mouseleave', () => { tip.style.opacity = '0'; });
  });

  // Keep full rows and their evidence triggers together while sorting.
  document.querySelectorAll('table.sortable-table').forEach(tbl => {
    const ths = Array.from(tbl.querySelectorAll('thead th'));
    const cell = el => {
      const group = el?.dataset.sortGroup || 'label';
      const value = el?.dataset.sortKey || el?.textContent.trim() || '';
      return {group, key:group.startsWith('number/') || group==='date' ? Number(value) : value};
    };
    const tbody = tbl.querySelector('tbody');
    const sourceRows = Array.from(tbody.rows);
    ths.forEach((th,col) => {
      if (th.hasAttribute('data-keep')) return;
      const label = th.textContent;
      th.dataset.printLabel = label;
      const btn = document.createElement('button');
      btn.type='button';
      const mark = document.createElement('span');
      mark.className='sort-ind';
      mark.setAttribute('aria-hidden','true');
      mark.textContent=' ↕';
      btn.textContent=label;
      btn.append(mark);
      th.replaceChildren(btn);
      th.setAttribute('aria-sort','none');
      btn.addEventListener('click',()=>{
        const asc = th.getAttribute('aria-sort')!=='ascending';
        ths.forEach(other=>{
          const ind=other.querySelector('.sort-ind');
          if (ind) { ind.textContent=' ↕'; other.setAttribute('aria-sort','none'); }
        });
        th.setAttribute('aria-sort',asc?'ascending':'descending');
        mark.textContent = asc ? ' ↑' : ' ↓';
        const rows=sourceRows.map(row=>({row,...cell(row.cells[col])}));
        rows.sort((a,b) => {
          if (a.group!==b.group) {
            if (a.group==='missing'||b.group==='missing') return a.group==='missing'?1:-1;
            return a.group.localeCompare(b.group);
          }
          return (asc?1:-1)*(typeof a.key==='number' && typeof b.key==='number' ? a.key-b.key :
            String(a.key).localeCompare(String(b.key),'zh-CN',{numeric:true,sensitivity:'base'}));
        });
        tbody.append(...rows.map(entry=>entry.row));
      });
    });
  });

  // 8. Slide-over Evidence Drawer
  const drawerWrap = document.getElementById('ev-drawer');
  const drawerTitle = document.getElementById('drawer-title');
  const drawerBody = document.getElementById('drawer-body');
  const drawerFilter = document.getElementById('drawer-filter');
  const sourcePicker = document.getElementById('drawer-source');
  const drawerCount = document.getElementById('drawer-count');
  let currentDrawerItems = evidenceList;
  let currentRefs = [], currentSection = '';
  function contexts(ev) {
    return (ev.uses||[]).filter(u => currentRefs.length ? currentRefs.includes(u.evidenceId) :
      !currentSection || u.moduleId===currentSection);
  }

  function renderDrawer(items){
    drawerBody.textContent = '';
    const q = (drawerFilter.value || '').trim().toLowerCase();
    const selected = sourcePicker.value ? items.filter(it=>(it.sourceLabel||'—')===sourcePicker.value) : items;
    const list = q ? selected.filter(it => (it.id + ' ' + it.title + ' ' + it.excerpt + ' ' + it.community + ' ' + it.sourceLabel + ' ' + it.documentId + ' ' +
      contexts(it).map(u=>[u.label,u.passage,u.reason].join(' ')).join(' ')).toLowerCase().includes(q)) : selected;
    drawerCount.textContent = list.length+' / '+items.length+' ${t("条快照","snapshots")}';
    drawerBody.scrollTop=0;
    if (!list.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:24px;text-align:center;color:var(--muted);font-size:13px;';
      empty.textContent = '${t("暂无匹配的原文证据。","No matching snapshots.")}';
      drawerBody.appendChild(empty);
      return;
    }
    list.forEach(ev => {
      const card = document.createElement('div');
      card.className = 'ev-item';
      const meta = document.createElement('div');
      meta.className = 'ev-meta';
      const b = document.createElement('b'); b.textContent = ev.id;
      meta.appendChild(b);
      meta.appendChild(document.createTextNode(' · ' + ev.sourceLabel + (ev.publishedAt ? ' · ' + ev.publishedAt : '')));
      card.appendChild(meta);
      const parts = contexts(ev);
      const keys = new Set();
      const more = document.createElement('details');
      const desc = document.createElement('summary');
      desc.textContent='${t("其他引用","Other references")}';
      more.append(desc);
      parts.forEach((part,idx) => {
        const text=[part.label,part.reason!==part.label?part.reason:'',part.passage].filter(Boolean).join('\\n');
        if(keys.has(text)) return;
        keys.add(text);
        const node = document.createElement('div');
        node.className='ev-passage';
        node.textContent=text;
        (idx>0 && !currentRefs.length ? more : card).appendChild(node);
      });
      if(more.childElementCount>1)card.append(more);
      if (ev.title) {
        const tl = document.createElement('div');
        tl.className = 'ev-title';
        tl.textContent = ev.title;
        card.appendChild(tl);
      }
      const ex = document.createElement('p');
      ex.className = 'ev-excerpt';
      ex.textContent = ev.excerpt;
      if(!parts.some(p=>p.passage && p.passage.trim()===ev.excerpt.trim())) card.appendChild(ex);
      const ft = document.createElement('div');
      ft.className = 'ev-foot';
      const rs = document.createElement('span'); rs.textContent = ev.uses?.length ? "" : ev.reason;
      ft.appendChild(rs);
      if (ev.url) {
        const a = document.createElement('a');
        a.href = ev.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        a.textContent = '${t("查看原文 ↗","Original ↗")}';
        ft.appendChild(a);
      } else if (ev.urlReason) {
        const nr = document.createElement('span');
        nr.textContent = ev.urlReason;
        ft.appendChild(nr);
      }
      card.appendChild(ft);
      drawerBody.appendChild(card);
    });
  }

  let lastDrawerTrigger = null;
  function closeDrawer(){
    drawerWrap.classList.remove('open');
    document.querySelector('.layout').inert = false;
    document.body.style.overflow = '';
    if (lastDrawerTrigger && typeof lastDrawerTrigger.focus === 'function') {
      lastDrawerTrigger.focus();
      lastDrawerTrigger = null;
    }
  }
  function openDrawer(ids, title, refs, sectionId){
    currentRefs = refs ? JSON.parse(refs) : [];
    currentSection = sectionId || "";
    drawerBody.scrollTop = 0;
    if (!drawerWrap.classList.contains("open")) lastDrawerTrigger = document.activeElement;
    const picked = ids ? [...new Set(ids.split(',').map(id => evMap.get(id.trim())).filter(Boolean))] : evidenceList;
    const sources = [...new Set(picked.map(it=>it.sourceLabel||'—'))];
    sourcePicker.replaceChildren(new Option('${t("全部来源","All sources")}',''), ...sources.map(s=>new Option(s,s)));
    sourcePicker.hidden=sources.length<2;
    currentDrawerItems = picked;
    drawerTitle.textContent = title || '${t("本报告全部原文证据","All sources")}';
    drawerFilter.value = '';
    renderDrawer(currentDrawerItems);
    drawerWrap.classList.add('open');
    document.querySelector('.layout').inert = true;
    document.body.style.overflow = 'hidden';
    drawerFilter.focus();
  }

  document.querySelectorAll('[data-open-ev]').forEach(btn => {
    if (btn.tagName.toLowerCase()!=='button') {
      btn.setAttribute('tabindex','0');
      btn.setAttribute('role','button');
      btn.setAttribute('aria-label',btn.dataset.evTitle || '原文');
      btn.addEventListener('keydown',e => {
        if(e.key==='Enter'||e.key===' ') {e.preventDefault();btn.dispatchEvent(new Event('click'));}
      });
    }
    btn.addEventListener('click', () => openDrawer(btn.dataset.openEv, btn.dataset.evTitle,btn.dataset.refIds,
      btn.dataset.module || btn.closest('section')?.dataset.secId));
  });
  document.getElementById('btn-all-ev').addEventListener('click', () => openDrawer(null, '${t("本报告全部原文证据","All sources")}（' + evidenceList.length + ' 条）'));
  document.getElementById('drawer-show-all').addEventListener('click', () => openDrawer(null, '${t("本报告全部原文证据","All sources")}（' + evidenceList.length + ' 条）'));
  drawerFilter.addEventListener('input', () => renderDrawer(currentDrawerItems));
  sourcePicker.addEventListener('change', () => renderDrawer(currentDrawerItems));
  document.getElementById('drawer-close').addEventListener('click', closeDrawer);
  drawerWrap.addEventListener('click', e => { if (e.target === drawerWrap) closeDrawer(); });
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && drawerWrap.classList.contains('open')) closeDrawer(); });
})();
</script>
</body>
</html>`;
}
