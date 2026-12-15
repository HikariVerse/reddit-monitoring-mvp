-- Only natural scheduler slots created under a live opt-in can enter the queue.
-- Legacy runs and manual requests retain NULL mail_grant and are never backfilled.
ALTER TABLE report_schedule
  ADD COLUMN revision bigint NOT NULL DEFAULT 1,
  ADD COLUMN mail_nonce uuid,
  ADD COLUMN mail_binding text,
  ADD COLUMN mail_authorized_at timestamptz,
  ADD COLUMN mail_template_version integer;

ALTER TABLE report_run
  ADD COLUMN schedule_revision bigint,
  ADD COLUMN mail_grant uuid,
  ADD COLUMN delivery_status text,
  ADD COLUMN delivery_check_at timestamptz,
  ADD COLUMN delivery_attempts integer NOT NULL DEFAULT 0;

ALTER TABLE report_mail ADD COLUMN evidence_keys text[] NOT NULL DEFAULT '{}';

-- squawk-ignore require-concurrent-index-creation
CREATE INDEX idx_report_delivery_pending ON report_run (delivery_check_at, created_at)
  WHERE delivery_status='pending';

-- Revoke in the same write even when a non-browser client changes a schedule.
-- Updating execution timestamps and status alone never rotates consent.
CREATE FUNCTION invalidate_schedule_mail() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.owner_user_id, NEW.project_id, NEW.monitor_id, NEW.name, NEW.template,
         NEW.config_json, NEW.cadence, NEW.interval_minutes, NEW.timezone, NEW.window_hours, NEW.max_daily_tokens)
     IS DISTINCT FROM
     ROW(OLD.owner_user_id, OLD.project_id, OLD.monitor_id, OLD.name, OLD.template,
         OLD.config_json, OLD.cadence, OLD.interval_minutes, OLD.timezone, OLD.window_hours, OLD.max_daily_tokens)
  THEN
    NEW.revision := OLD.revision + 1;
  END IF;
  IF NEW.revision <> OLD.revision OR (OLD.enabled AND NOT NEW.enabled) THEN
    NEW.mail_binding := NULL;
    NEW.mail_authorized_at := NULL;
    NEW.mail_template_version := NULL;
    NEW.mail_nonce := gen_random_uuid();
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER report_schedule_revoke_mail
BEFORE UPDATE ON report_schedule
FOR EACH ROW EXECUTE FUNCTION invalidate_schedule_mail();
