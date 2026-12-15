-- Add product allowances without touching role, collection or provider policies.
UPDATE plan_collection_policy SET report_limits =
  CASE WHEN plan_tier='pro'
    THEN '{"dailyAssistant":50,"dailyMcpWrites":50,"dailyEmails":30}'::jsonb
    ELSE '{"dailyAssistant":5,"dailyMcpWrites":5,"dailyEmails":3}'::jsonb
  END || report_limits;

-- Store no prompts, addresses, API credentials or raw client keys.
CREATE TABLE subscription_usage (
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  feature text NOT NULL CHECK (feature IN ('assistant', 'mcpWrite', 'email')),
  operation_hash text NOT NULL,
  used_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  tokens integer CHECK (tokens IS NULL OR (tokens >= 0 AND feature='assistant')),
  PRIMARY KEY (user_id,feature,operation_hash)
);
CREATE INDEX subscription_usage_window ON subscription_usage(user_id,used_at);

ALTER TABLE app_user ADD COLUMN renewal_requested_at timestamptz;
ALTER TABLE subscription_group ADD COLUMN revision integer NOT NULL DEFAULT 1;
