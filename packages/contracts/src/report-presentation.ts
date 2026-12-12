/** Human-readable labels for the reader, copied summary and offline export.
 * Keep the stored text and model input intact, including their source markers. */
const sources: Record<string, string> = {
  "站内 X (Twitter) API 采集数据": "X",
  "站内 Reddit API 采集数据": "Reddit 在线资料",
  "Reddit 研究资料": "Reddit",
  "Reddit 已归档资料": "Reddit 归档",
  "站内资讯信息流（RSS / Web）": "资讯",
  "站内全部已入库数据（信息流 + Reddit + X）": "站内资料",
  "指定研究项目已采集样本": "项目资料",
  x: "X", x_api: "X", twitter: "X", reddit: "Reddit", reddit_api: "Reddit", reddit_archive: "Reddit 归档",
};

export function reportSourceName(label: string) {
  return Object.hasOwn(sources, label) ? sources[label] : label;
}

export function reportSampleLabel(scope: { sourceLabel: string; analyzedCount: number; analyzedUnit: string }) {
  const unit = scope.analyzedUnit === "核心有效样本" ? "条有效样本"
    : scope.analyzedUnit === "去重资讯事件" ? "条去重资讯" : scope.analyzedUnit;
  return reportSourceName(scope.sourceLabel) + " " + scope.analyzedCount.toLocaleString() + " " + unit;
}

export function reportCoverageLine(scopes: readonly { sourceLabel: string; analyzedCount: number; analyzedUnit: string }[]) {
  const covered = scopes.filter(s => s.analyzedCount > 0);
  const missing = scopes.filter(s => s.analyzedCount === 0).map(s => reportSourceName(s.sourceLabel));
  return [...covered.map(reportSampleLabel),
    ...(missing.length ? [missing.join("、") + " 暂无有效样本"] : [])].join(" · ");
}

export function evidenceSource(ev: { platform?: string; sourceLabel: string; community?: string | null }) {
  const source = reportSourceName(ev.sourceLabel);
  const group = ev.community?.trim();
  if (!group || [source, ev.sourceLabel, ev.platform].some(value => value?.toLowerCase() === group.toLowerCase())) return source;
  if (/^(?:reddit|reddit_archive|reddit_api)$/i.test(ev.platform ?? "")) {
    return source + " · r/" + group.replace(/^\/?r\//i, "");
  }
  return source + " · " + group;
}

export function evidenceExcerpt(ev: { title?: string; excerpt: string }) {
  const parts = /^\[Title\] (.*?)\n\[Opening context\] ([\s\S]*)$/.exec(ev.excerpt);
  if (!parts) return ev.excerpt;
  const title = parts[1].trim();
  const text = parts[2].replace("\n[Matched passage] ", "\n\n匹配段落\n");
  return !title || ev.title?.trim().startsWith(title.replace(/ \[…\]$/, "")) ? text : title + "\n\n" + text;
}
