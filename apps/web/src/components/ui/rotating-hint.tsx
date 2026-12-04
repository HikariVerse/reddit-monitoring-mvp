import { useEffect, useState } from 'react';

/**
 * 搜索框里的示例词轮播。
 *
 * 取代「快捷研究方向」这一行常驻按钮：示例词直接出现在输入框的文字起点上，
 * 像占位符一样随输入光标位置对齐，一段时间后向上滚到下一条。
 * 它同时是可用的入口 —— 点击当前这条会把词填进输入框（**不直接运行**），
 * 由用户确认后再点「开始研究 / 开始探索」。避免滚动途中误触直接跳走。
 *
 * 实现要点：
 * - 滚动用一条纵向轨道 translateY 实现，末尾复制首项，越界后瞬时归零，因此循环无回弹。
 * - 鼠标悬停或键盘聚焦时暂停，保证用户要点的那条词不会在按下前滚走。
 * - `prefers-reduced-motion` 下不轮播、不做过渡，直接停在第一条。
 */
export function RotatingHint({
  items,
  onPick,
  className = '',
  intervalMs = 3400,
  actionHint = '点击填入搜索框',
}: {
  items: readonly string[];
  onPick: (item: string) => void;
  className?: string;
  intervalMs?: number;
  actionHint?: string;
}) {
  const list = items.filter((item) => item.trim().length > 0);
  const [index, setIndex] = useState(0);
  const [snapToTop, setSnapToTop] = useState(false);
  const [paused, setPaused] = useState(false);
  const reduceMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (reduceMotion || paused || list.length < 2) return;
    const timer = window.setInterval(() => setIndex((value) => value + 1), intervalMs);
    return () => window.clearInterval(timer);
  }, [reduceMotion, paused, list.length, intervalMs]);

  /* 滚到复制出来的首项后瞬时归零，形成无缝循环。
     用定时器而不是 transitionend：切到后台标签页时过渡可能不触发，
     那样轨道会卡在末项，用户永远看到同一条。 */
  useEffect(() => {
    if (index < list.length) return;
    const timer = window.setTimeout(() => {
      setSnapToTop(true);
      setIndex(0);
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => setSnapToTop(false)));
    }, 460);
    return () => window.clearTimeout(timer);
  }, [index, list.length]);

  if (list.length === 0) return null;

  const active = list[index % list.length];

  return (
    <button
      type="button"
      className={`rotating-hint ${className}`.trim()}
      onClick={() => onPick(active)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      title={`${active} · ${actionHint}`}
      aria-label={`${active}，${actionHint}`}
    >
      <span
        className={`rotating-hint-track ${snapToTop ? 'is-snap' : ''}`}
        style={{ transform: `translateY(${-1.5 * Math.min(index, list.length)}em)` }}
      >
        {[...list, list[0]].map((item, position) => (
          <span className="rotating-hint-line" key={`${item}-${position}`}>
            {item}
          </span>
        ))}
      </span>
    </button>
  );
}

function usePrefersReducedMotion(): boolean {
  // 初始值在挂载时读取一次，避免在 effect 里直接 setState（也会多渲染一帧）
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}
