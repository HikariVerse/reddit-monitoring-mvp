-- Daily budget for the shared report model. No prompts, provider URLs, responses or credentials.
CREATE TABLE report_model_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  budget_day date NOT NULL DEFAULT (clock_timestamp() AT TIME ZONE 'UTC')::date,
  purpose text NOT NULL CHECK (purpose IN ('report','terms','evidence','assistant','probe','legacy')),
  run_id uuid,
  schedule_id uuid,
  reserved_tokens bigint NOT NULL CHECK (reserved_tokens > 0),
  reported_tokens bigint CHECK (reported_tokens >= 0),
  status text NOT NULL CHECK (status IN ('reserved','settled','unknown','released')),
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  finished_at timestamptz,
  CHECK ((status='reserved') = (finished_at IS NULL)),
  CHECK (status <> 'settled' OR reported_tokens IS NOT NULL)
);
CREATE INDEX report_model_usage_day ON report_model_usage(budget_day, schedule_id);
CREATE INDEX report_model_usage_expiry ON report_model_usage(expires_at) WHERE status='reserved';
CREATE INDEX report_model_usage_run ON report_model_usage(run_id) WHERE run_id IS NOT NULL;
-- Preserve today's prior known report usage. Historical per-request timing was not recorded.
INSERT INTO report_model_usage (budget_day,purpose,run_id,schedule_id,reserved_tokens,reported_tokens,status,reserved_at,expires_at,finished_at)
SELECT (created_at AT TIME ZONE 'UTC')::date,'legacy',id,schedule_id,
       (llm_usage_json->>'totalTokens')::bigint,(llm_usage_json->>'totalTokens')::bigint,
       'settled',created_at,now(),now()
FROM report_run
WHERE created_at >= date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
  AND (llm_usage_json->>'totalTokens') ~ '^[1-9][0-9]{0,15}$';
