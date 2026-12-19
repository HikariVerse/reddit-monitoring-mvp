UPDATE plan_collection_policy SET report_limits =
  (CASE WHEN plan_tier='pro' THEN
    '{"dailySmart":10,"dailyDeep":2,"studyCents":300,"monthCents":5000,"studyWindows":1350,"parallelStudies":2,"multiSource":1}'::jsonb
   ELSE
    '{"dailySmart":0,"dailyDeep":0,"studyCents":0,"monthCents":0,"studyWindows":300,"parallelStudies":1,"multiSource":1}'::jsonb
   END) || report_limits,revision=revision+1;
CREATE INDEX IF NOT EXISTS research_owner_time ON report_run(owner_user_id,created_at) WHERE plan_json ? 'atlas';
ALTER TABLE research_step ADD COLUMN reserved_at timestamptz;
UPDATE research_step SET reserved_at=updated_at WHERE usage_id IS NOT NULL;
ALTER TABLE research_step ALTER COLUMN reserved_at SET DEFAULT now();
CREATE INDEX research_step_charges ON research_step(reserved_at,run_id) WHERE usage_id IS NOT NULL;
