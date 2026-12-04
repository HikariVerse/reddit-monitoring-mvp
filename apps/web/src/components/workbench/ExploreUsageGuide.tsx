import { GuideConnector, GuideStep, UsageGuide } from './usage-guide';

/**
 * 探索页二级栏的使用流程图示：提问 → 圈范围 → 读面板。
 * 与报告页共用同一套图示外壳（usage-guide），只替换中间的三段图形。
 */
export function ExploreUsageGuide() {
  return (
    <UsageGuide
      viewBox="0 0 198 254"
      ariaLabel="智能洞察探索三步使用流程：输入研究主题，选择资料范围，查看分析面板并核对原文证据"
      note="结果按业务场景分组，每块面板都可下钻到原文。"
    >
      {/* ① 研究启动器：搜索框 + 唯一的启动按钮 */}
      <g>
        <rect x="8" y="4" width="182" height="36" rx="6" fill="var(--ds-surface)" stroke="var(--ds-border)" />
        <circle cx="26" cy="21" r="5.2" fill="none" stroke="var(--ds-signal)" strokeWidth="1.6" />
        <path d="M30 25 L34.4 29.4" stroke="var(--ds-signal)" strokeWidth="1.6" strokeLinecap="round" />
        <rect x="41" y="16" width="74" height="5" rx="2.5" fill="var(--ds-border)" />
        <rect x="41" y="25" width="46" height="5" rx="2.5" fill="var(--ds-border-soft)" />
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

      <GuideStep number="1" label="品牌、品类或一个研究主题" y={58} />

      <GuideConnector from={66} to={80} />

      {/* ② 资料范围：平台（默认）/ 站内资料 / 历史归档，默认项带选中态 */}
      <g>
        <rect x="8" y="86" width="58" height="26" rx="5" fill="var(--ds-selected)" stroke="var(--ds-signal)" strokeOpacity="0.5" />
        <rect x="70" y="86" width="58" height="26" rx="5" fill="var(--ds-surface-subtle)" stroke="var(--ds-border)" />
        <rect x="132" y="86" width="58" height="26" rx="5" fill="var(--ds-surface-subtle)" stroke="var(--ds-border)" />

        <g fill="none" stroke="var(--ds-signal)" strokeWidth="1.3">
          <circle cx="28" cy="99" r="8" />
          <ellipse cx="28" cy="99" rx="3.4" ry="8" />
          <path d="M20.4 96.6 h15.2 M20.4 101.4 h15.2" strokeOpacity="0.6" />
        </g>
        <path
          d="M56 90.5 l2 2 3.6 -4"
          fill="none"
          stroke="var(--ds-signal)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <g stroke="var(--ds-text-muted)" strokeWidth="1.3" strokeLinecap="round">
          <path d="M82 95 h18" />
          <path d="M82 100 h26" />
          <path d="M82 105 h14" />
        </g>

        <g fill="none" stroke="var(--ds-text-muted)" strokeWidth="1.3">
          <ellipse cx="161" cy="94.5" rx="8" ry="3" />
          <path d="M153 94.5 v10 c0 1.7 3.6 3 8 3 s8 -1.3 8 -3 v-10" />
          <path d="M153 99.5 c0 1.7 3.6 3 8 3 s8 -1.3 8 -3" strokeOpacity="0.5" />
        </g>
      </g>

      <GuideStep number="2" label="选平台、时间与资料范围" y={130} />

      <GuideConnector from={138} to={152} />

      {/* ③ 结果：多维分析面板，每块都能回到原文 */}
      <g>
        <rect x="8" y="158" width="88" height="34" rx="5" fill="var(--ds-surface)" stroke="var(--ds-border)" />
        <path d="M16 186 H88" stroke="var(--ds-border-soft)" strokeWidth="1" />
        <polyline
          points="18,182 32,174 46,178 60,168 74,172 86,164"
          fill="none"
          stroke="var(--ds-signal)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <rect x="102" y="158" width="88" height="34" rx="5" fill="var(--ds-surface)" stroke="var(--ds-border)" />
        <path d="M110 186 H182" stroke="var(--ds-border-soft)" strokeWidth="1" />
        <g fill="var(--chart-3)">
          <rect x="112" y="178" width="7" height="8" rx="1.5" />
          <rect x="124" y="172" width="7" height="14" rx="1.5" />
          <rect x="136" y="176" width="7" height="10" rx="1.5" />
          <rect x="148" y="168" width="7" height="18" rx="1.5" />
          <rect x="160" y="174" width="7" height="12" rx="1.5" />
          <rect x="172" y="166" width="7" height="20" rx="1.5" />
        </g>

        <rect x="8" y="196" width="88" height="34" rx="5" fill="var(--ds-surface)" stroke="var(--ds-border)" />
        <circle cx="50" cy="213" r="9" fill="none" stroke="var(--chart-2)" strokeWidth="5" />
        <path d="M50 204 A9 9 0 0 1 57.8 217.5" fill="none" stroke="var(--ds-signal)" strokeWidth="5" />

        <rect x="102" y="196" width="88" height="34" rx="5" fill="var(--ds-surface)" stroke="var(--ds-border)" />
        <g fill="var(--ds-signal)">
          <rect x="126" y="204" width="8" height="8" rx="1.5" opacity="0.85" />
          <rect x="137" y="204" width="8" height="8" rx="1.5" opacity="0.35" />
          <rect x="148" y="204" width="8" height="8" rx="1.5" opacity="0.6" />
          <rect x="159" y="204" width="8" height="8" rx="1.5" opacity="0.25" />
          <rect x="126" y="215" width="8" height="8" rx="1.5" opacity="0.3" />
          <rect x="137" y="215" width="8" height="8" rx="1.5" opacity="0.7" />
          <rect x="148" y="215" width="8" height="8" rx="1.5" opacity="0.45" />
          <rect x="159" y="215" width="8" height="8" rx="1.5" opacity="0.9" />
        </g>
      </g>

      <GuideStep number="3" label="逐面板核对结论与原文证据" y={244} />
    </UsageGuide>
  );
}
