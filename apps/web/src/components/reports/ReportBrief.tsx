import { evidenceContexts, type readingBrief } from '../../../../../packages/contracts/src/report-reading';
import type { ReportEvidencePopulation, ReportEvidenceUse } from '../../../../../packages/contracts/src/reports';

export type InspectEvidence = (ids: string[], title: string, refs?: string[], sectionId?: string) => void;

export function ReportBrief({brief, open, jump, expand}: {
  brief: ReturnType<typeof readingBrief>;
  open: InspectEvidence;
  jump: (sectionId: string) => void;
  expand: () => void;
}) {
  const {notes, en} = brief;
  const t = (zh: string, english: string) => en ? english : zh;
  return <section className="rw-brief" aria-labelledby="report-decision-heading">
    <div className="rw-brief-heading">
      <h2 id="report-decision-heading">{t("关键发现与核查", "Findings and next steps")}</h2>
      <button type="button" onClick={expand}>{t("查看完整摘要", "Full summary")}</button>
    </div>
    {notes.map(({finding, members, sectionId, populations, denominator, next}, i) => {
      const point = populations[0];
      return <article key={i}>
        <h3><span aria-hidden="true">{String(i + 1).padStart(2,"0")}</span>{finding.title}</h3>
        <p>{finding.text}</p>
        {next && <p className="rw-next"><b>{t("下一步","Next")}</b> {next}</p>}
        <div className="rw-brief-meta">
          {denominator && <span>{denominator}</span>}
          {members.length>0 && <button type="button" onClick={() => open(members, finding.title, populations.map(p=>p.evidenceId), sectionId)}>
            {t("核对原文", "Review sources")} ({members.length})</button>}
          <button type="button" onClick={() => jump(sectionId)}>{t("查看分析", "View analysis")} ↗</button>
        </div>
        {point && <div className="rw-brief-proof">
          {populations.map((p,i) => <span key={i}>{p.label} · {t("已存", "Saved")} {p.savedEvidenceIds.length}/{p.total}</span>)}
        </div>}
      </article>;
    })}
    <p className="rw-brief-disclaimer">{t("按来源独立统计。个案和讨论量不能推断市场规模或销量。","Each source is counted separately. Individual reports and mentions cannot establish sales.")}</p>
  </section>;
}

export function EvidenceLinks({point, open, live, en}: {point: ReportEvidencePopulation; open: InspectEvidence;
  live: (p: ReportEvidencePopulation) => void; en: boolean}) {
  const saved = point.savedEvidenceIds;
  return <div className="rw-proof">
    {saved.length > 0 && <button type="button" onClick={() => open(saved, point.label, [point.evidenceId])}>
      {en ? "Saved" : "已存"} {saved.length}/{point.total}</button>}
    {!point.snapshotOnly && point.total > 0 && <button type="button" onClick={() => live(point)}>{en ? "All members" : "全部原文"} ({point.total})</button>}
  </div>;
}

export function EvidencePassages({uses, refs, sectionId}: {uses?: ReportEvidenceUse[]; refs?: string[]; sectionId?: string}) {
  const contexts = evidenceContexts(uses, refs, sectionId);
  if (!contexts.length) return null;
  const main = refs?.length ? contexts : contexts.slice(0,1);
  const render = (row: typeof contexts[number], i: number) =>
    <div key={i} className="rw-passage">
      <strong>{row.title}</strong>
      {row.reason !== row.title && <div>{row.reason}</div>}
      {row.passage && <blockquote>{row.passage}</blockquote>}
    </div>;
  return <>{main.map(render)}
    {contexts.length > main.length && <details>
      <summary>其他引用 ({contexts.length - main.length})</summary>
      {contexts.slice(main.length).map(render)}
    </details>}
  </>;
}
