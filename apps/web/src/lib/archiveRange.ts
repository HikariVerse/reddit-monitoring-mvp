// Archive and project timestamps are half-open. The picker displays inclusive UTC dates.
export function archiveWindows(
  months: readonly string[], from?: string | null, to?: string | null, now = Date.now(),
) {
  const floor = from ? Date.parse(from) : -Infinity;
  const ceiling = Math.min(now, to ? Date.parse(to) - 1 : Infinity);
  return [...months].sort().flatMap(month => {
    const start = new Date(month + '-01T00:00:00Z');
    const first = Math.max(start.valueOf(), floor);
    const last = Math.min(start.setUTCMonth(start.getUTCMonth() + 1) - 1, ceiling);
    if (!(first <= last)) return [];
    return [{ from: new Date(first).toISOString().slice(0, 10), to: new Date(last).toISOString().slice(0, 10) }];
  });
}

export function overlapsArchive(windows: ReturnType<typeof archiveWindows>, from: string, to: string) {
  return windows.some(w => (!from || from <= w.to) && (!to || to >= w.from));
}
