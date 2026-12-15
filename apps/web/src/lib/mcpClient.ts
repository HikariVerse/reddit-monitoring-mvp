export const scopeLabels: Record<string,string> = {
  feed: "资讯", study: "研究与证据", report: "报告与运行进度",
  "project.save": "保存到私有项目", "report.create": "生成纯数据报告",
  "schedule.read":"计划与最近执行", "schedule.draft":"新建和编辑暂停计划", "schedule.control":"暂停和恢复已启用过的计划",
};
export const writeScope=(s:string)=>["project.save","report.create","schedule.draft","schedule.control"].includes(s);
export const scheduleNotice="计划写入限已保存的资讯，不能授权邮件、采集或调用模型。首次启用或修改后需要网页确认。恢复仅限由 MCP 暂停后未变更的计划，后续执行会消耗报告额度。吊销连接不会停止计划。";
export async function request(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  if (res.status === 202) return;
  const body = await res.json();
  if (!res.ok || body.error) throw new Error(body.error?.message || "请求失败，请稍后重试。");
  return body;
}

