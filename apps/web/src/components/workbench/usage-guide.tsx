import { useId, type ReactNode } from 'react';

/**
 * 二级栏底部的使用流程图示外壳。
 *
 * 报告与探索的二级栏都只有寥寥几个入口，剩余大面积留白。与其删掉这一栏，
 * 不如用一张极简流程图说明「这一步做什么、下一步去哪」：它既填满留白，
 * 也让用户在第一屏就知道这个模块怎么用。
 *
 * 所有图形颜色走语义令牌（--ds-* / --chart-*），因此 17 套主题下
 * 角色含义不变，不需要为皮肤维护第二份配色。
 */
export function UsageGuide({
  viewBox,
  ariaLabel,
  caption = '使用流程',
  stepsLabel = '3 步',
  note,
  children,
}: {
  viewBox: string;
  ariaLabel: string;
  caption?: string;
  stepsLabel?: string;
  note: string;
  children: ReactNode;
}) {
  const captionId = useId();
  return (
    <figure className="usage-guide" aria-labelledby={captionId}>
      <figcaption className="usage-guide-head" id={captionId}>
        <span className="usage-guide-title">{caption}</span>
        <span className="usage-guide-steps">{stepsLabel}</span>
      </figcaption>
      <svg className="usage-guide-svg" viewBox={viewBox} role="img" aria-label={ariaLabel}>
        {children}
      </svg>
      <p className="usage-guide-note">{note}</p>
    </figure>
  );
}

/** 步骤行：左侧序号徽章 + 一句说明，说明与序号基线对齐。 */
export function GuideStep({ number, label, y }: { number: string; label: string; y: number }) {
  return (
    <g>
      <circle cx="15" cy={y} r="7" fill="var(--ds-signal)" />
      <text x="15" y={y} className="usage-guide-num" dominantBaseline="central" textAnchor="middle">
        {number}
      </text>
      <text x="29" y={y} className="usage-guide-label" dominantBaseline="central">
        {label}
      </text>
    </g>
  );
}

/** 步骤之间的连接线。细实线比虚线更容易在 1× 下看清；
 *  渐变对零宽竖直路径会退化，所以用纯色 + 透明度。 */
export function GuideConnector({ from, to }: { from: number; to: number }) {
  const end = to - 4;
  return (
    <g>
      <path d={`M99 ${from} V${end}`} stroke="var(--ds-signal)" strokeOpacity="0.35" strokeWidth="1.6" strokeLinecap="round" />
      <path
        d={`M95.8 ${end - 2.6} L99 ${to} L102.2 ${end - 2.6}`}
        fill="none"
        stroke="var(--ds-signal)"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}
