-- Existing tiers retain indefinite access until explicitly changed.
ALTER TABLE app_user
  ADD COLUMN IF NOT EXISTS plan_source text NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS plan_started_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS plan_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS plan_end_requested boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS plan_exception jsonb,
  ADD COLUMN IF NOT EXISTS plan_exception_until timestamptz;
ALTER TABLE app_user ALTER COLUMN plan_source SET DEFAULT 'base';

CREATE TABLE IF NOT EXISTS subscription_group (
  name text PRIMARY KEY,
  limits jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS subscription_member (
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  group_name text NOT NULL REFERENCES subscription_group(name) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, group_name)
);
ALTER TABLE plan_collection_policy
  ADD COLUMN IF NOT EXISTS report_limits jsonb;
UPDATE plan_collection_policy SET report_limits = CASE WHEN plan_tier='pro'
  THEN '{"maxSchedules":20,"dailyReports":100,"minMinutes":60}'::jsonb
  ELSE '{"maxSchedules":3,"dailyReports":10,"minMinutes":1440}'::jsonb END
WHERE report_limits IS NULL;
