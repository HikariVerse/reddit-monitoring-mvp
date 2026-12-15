import type { Pool } from "pg";
import { fail } from "../../shared/errors";
import type { ReportScheduleRow } from "./sql";

export type ScheduleClock = Pick<ReportScheduleRow,
  "cadence" | "timezone" | "interval_minutes" | "window_hours" | "created_at" | "config_json">;

export async function scheduleWindow(pool: Pool, schedule: ScheduleClock, end: Date) {
  const cfg = schedule.config_json;
  if (cfg.windowMode==="recent_days") {
    const midnight = Date.UTC(end.getUTCFullYear(),end.getUTCMonth(),end.getUTCDate()+1);
    return {from:new Date(midnight-Number(cfg.windowDays)*86400000).toISOString(),to:new Date(midnight).toISOString()};
  }
  const windowTo = cfg.windowMode === "fixed" ? new Date(String(cfg.windowEnd)).toISOString() : end.toISOString();
  let windowStart = new Date(end.getTime() - schedule.window_hours * 3_600_000);
  if (cfg.windowMode === "fixed") windowStart = new Date(String(cfg.windowStart));
  if (cfg.windowMode === "cumulative") {
    const start = typeof cfg.windowStart === "string" ? Date.parse(cfg.windowStart) : schedule.created_at.getTime();
    if (!Number.isFinite(start) || start >= end.getTime()) fail(422, "invalid_schedule_window_start");
    windowStart = new Date(start);
  } else if (cfg.windowMode === "period") {
    const cadence = { daily: "1 day", weekly: "7 days", monthly: "1 month" };
    if (schedule.cadence === "custom_interval") {
      windowStart = new Date(end.getTime() - (schedule.interval_minutes ?? 5) * 60_000);
    } else {
      const { rows: [bounds] } = await pool.query<{ from: Date }>(
        `SELECT (($1::timestamptz AT TIME ZONE z.name) - $3::interval) AT TIME ZONE z.name AS "from"
         FROM pg_timezone_names z WHERE z.name = $2`, [end, schedule.timezone, cadence[schedule.cadence]],
      );
      if (!bounds) fail(422, "invalid_schedule_timezone");
      windowStart = bounds.from;
    }
  }
  return { from: windowStart.toISOString(), to: windowTo };
}

export async function recordCompletedTick(pool: Pool, lane: "delivery" | "schedules", intervalMs: number) {
  await pool.query(
    `INSERT INTO report_scheduler_pulse(lane,completed_at,stale_at)
     VALUES ($1,now(),now()+$2*interval '1 millisecond')
     ON CONFLICT(lane) DO UPDATE SET completed_at=EXCLUDED.completed_at,stale_at=EXCLUDED.stale_at
     WHERE report_scheduler_pulse.completed_at < EXCLUDED.completed_at`,
    [lane, Math.max(90_000, intervalMs * 3)],
  );
}

export async function schedulerHealth(pool: Pool) {
  const {rows} = await pool.query<{lane:string; completed_at:Date; fresh:boolean}>(
    "SELECT lane,completed_at,stale_at>now() AS fresh FROM report_scheduler_pulse",
  );
  const status = (key: string) => {
    const lane = rows.find(row => row.lane === key);
    return {lastSuccess: lane?.completed_at ?? null, fresh: lane?.fresh ?? false};
  };
  return {schedules: status("schedules"), delivery: status("delivery")};
}
