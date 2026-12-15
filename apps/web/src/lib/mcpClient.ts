export const scopeLabels: Record<string,string> = {
  feed: "资讯", study: "研究与证据", report: "报告与运行进度",
  "project.save": "保存到私有项目", "report.create": "生成纯数据报告",
};
export async function request(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  if (res.status === 202) return;
  const body = await res.json();
  if (!res.ok || body.error) throw new Error(body.error?.message || "请求失败，请稍后重试。");
  return body;
}

