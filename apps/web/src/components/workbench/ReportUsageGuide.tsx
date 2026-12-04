import { GuideConnector, GuideStep, UsageGuide } from './usage-guide';

/**
 * 报告页二级栏的使用流程图示：提问 → 确认方案 → 生成并导出。
 * 与探索页共用同一套图示外壳，只替换中间的三段图形，
 * 保证两个模块的说明块在排版、字号、节奏上完全一致。
 */
export function ReportUsageGuide() {
  return (
    <UsageGuide
      viewBox="0 0 198 266"
      ariaLabel="报告创建三步使用流程：用一句话提出研究问题，确认模板与平台时间样本，生成报告并导出独立 HTML"
      note="报告按章节组织，结论带证据编号，可在线阅读或导出独立 HTML。"
    >
      {/* ① 提问：一句话输入 + 唯一的启动按钮（与探索共用同一套启动器外观） */}
      <g>
        <rect x="8" y="4" width="182" height="36" rx="6" fill="var(--ds-surface)" stroke="var(--ds-border)" />
        <path d="M22 14 V30" stroke="var(--ds-signal)" strokeWidth="1.6" strokeLinecap="round" />
        <rect x="33" y="16" width="70" height="5" rx="2.5" fill="var(--ds-border)" />
        <rect x="33" y="25" width="44" height="5" rx="2.5" fill="var(--ds-border-soft)" />
        <rect x="158" y="12" width="26" height="20" rx="5" fill="var(--ds-brand-accent)" />
        <path
          d="M167 22 h7 M171.4 19.2 l2.8 2.8 -2.8 2.8"
          fill="none"
          stroke="var(--ds-on-brand-accent)"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      <GuideStep number="1" label="一句话说清研究问题" y={58} />

      <GuideConnector from={66} to={80} />

      {/* ② 确认方案：模板、平台与时间、样本上限逐项确认后再开跑 */}
      <g>
        <rect x="8" y="86" width="182" height="62" rx="5" fill="var(--ds-surface)" stroke="var(--ds-border)" />
        {[92, 110, 128].map((top, index) => (
          <g key={top}>
            <circle cx="20" cy={top + 8} r="5.4" fill="var(--ds-selected)" stroke="var(--ds-signal)" strokeWidth="1.2" />
            <path
              d={`M17.4 ${top + 8} l1.9 1.9 3.3 -3.7`}
              fill="none"
              stroke="var(--ds-signal)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect x="32" y={top + 6} width="60" height="4" rx="2" fill="var(--ds-border)" />
            <rect
              x="104"
              y={top + 2}
              width="78"
              height="12"
              rx="3.5"
              fill="var(--ds-surface-subtle)"
              stroke="var(--ds-border-soft)"
            />
            <rect x="110" y={top + 6} width={index === 2 ? 24 : 34} height="4" rx="2" fill="var(--ds-border-soft)" />
          </g>
        ))}
      </g>

      <GuideStep number="2" label="确认模板、平台与样本" y={166} />

      <GuideConnector from={174} to={188} />

      {/* ③ 成稿：分章节的报告 + 导出独立 HTML */}
      <g>
        <rect x="8" y="194" width="104" height="46" rx="5" fill="var(--ds-surface)" stroke="var(--ds-border)" />
        <rect x="15" y="201" width="46" height="5" rx="2.5" fill="var(--ds-signal)" fillOpacity="0.75" />
        <rect x="15" y="211" width="86" height="3.5" rx="1.75" fill="var(--ds-border)" />
        <rect x="15" y="217.5" width="66" height="3.5" rx="1.75" fill="var(--ds-border-soft)" />
        <g fill="var(--chart-2)" fillOpacity="0.55">
          <rect x="15" y="228" width="7" height="7" rx="1.5" />
          <rect x="25" y="224" width="7" height="11" rx="1.5" />
          <rect x="35" y="226" width="7" height="9" rx="1.5" />
          <rect x="45" y="221" width="7" height="14" rx="1.5" />
          <rect x="55" y="225" width="7" height="10" rx="1.5" />
        </g>

        <rect x="122" y="200" width="68" height="34" rx="6" fill="var(--ds-surface-subtle)" stroke="var(--ds-border)" />
        <g fill="none" stroke="var(--ds-signal)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M136 206 V214" />
          <path d="M132.6 210.8 L136 214.2 L139.4 210.8" />
          <path d="M131 219.5 h10" />
          <path d="M131 216.5 v3 h10 v-3" strokeOpacity="0.55" />
        </g>
        <rect x="147" y="208" width="30" height="4" rx="2" fill="var(--ds-border)" />
        <rect x="147" y="215" width="20" height="4" rx="2" fill="var(--ds-border-soft)" />
      </g>

      <GuideStep number="3" label="生成报告并导出 HTML" y={254} />
    </UsageGuide>
  );
}
