import { UsageGuide } from './usage-guide';

/**
 * 研究空间二级栏的「研究工作流」图示：新建 → 补充资料 → 分析 → 报告。
 *
 * 与探索/报告的图示共用 UsageGuide 外壳（同一张卡、同一个「N 步」徽标、
 * 同一套字号），只是这里用横向四格：研究空间本身是「资料 → 分析 → 成稿」
 * 的流水线，横排比竖排更贴合它的语义。
 */
export function ResearchWorkflowGuide() {
  return (
    <UsageGuide
      viewBox="0 0 210 62"
      ariaLabel="研究工作流：新建研究、补充资料、开展分析、形成报告"
      caption="研究工作流"
      stepsLabel="4 步"
      note="建立研究，组织资料，开展分析并形成可追溯报告。"
    >
      <g fill="var(--ds-surface-subtle)" stroke="var(--ds-border)">
        <rect x="1" y="3" width="44" height="31" rx="6" />
        <rect x="55" y="3" width="44" height="31" rx="6" />
        <rect x="109" y="3" width="44" height="31" rx="6" />
        <rect x="163" y="3" width="44" height="31" rx="6" fill="var(--ds-brand-accent)" stroke="var(--ds-brand-accent)" />
      </g>

      <g fill="none" stroke="var(--ds-signal)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        {/* 新建研究：文档 + 加号 */}
        <path d="M12 11h20v17H12zM22 15v9m-4.5-4.5h9" />
        {/* 补充资料：数据库 */}
        <ellipse cx="77" cy="12" rx="9.5" ry="3.6" />
        <path d="M67.5 12v13c0 4.6 19 4.6 19 0V12M67.5 17.8c0 4.6 19 4.6 19 0" />
        {/* 分析：折线 */}
        <path d="M119 10v18h24M123 22l5.5-6.5 4.5 3.6 7-9.5" />
        {/* 报告：文档 + 文字行 */}
        <path d="M177 9h16v20h-16zM181 14h8M181 18.5h8M181 23h5" />
      </g>

      {/* 三步之间的箭头：只在格子缝隙里，不压住图标 */}
      <g fill="none" stroke="var(--ds-signal)" strokeOpacity="0.6" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M47 18.5h5.5m-2.6-2.6 2.6 2.6-2.6 2.6" />
        <path d="M101 18.5h5.5m-2.6-2.6 2.6 2.6-2.6 2.6" />
        <path d="M155 18.5h5.5m-2.6-2.6 2.6 2.6-2.6 2.6" />
      </g>

      <g className="usage-guide-mini-label" textAnchor="middle" fill="var(--ds-text-secondary)">
        <text x="23" y="47">新建</text>
        <text x="77" y="47">补充资料</text>
        <text x="131" y="47">分析</text>
        <text x="185" y="47">报告</text>
      </g>
    </UsageGuide>
  );
}
