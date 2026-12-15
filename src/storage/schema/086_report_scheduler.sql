-- Preserve the natural slot (and therefore idempotency key) across transient errors.
ALTER TABLE report_schedule ADD COLUMN retry_after timestamptz;

-- Global freshness only. Never expose queue contents or account information.
CREATE TABLE report_scheduler_pulse (
  lane text PRIMARY KEY CHECK (lane IN ('schedules','delivery')),
  completed_at timestamptz NOT NULL,
  stale_at timestamptz NOT NULL
);
