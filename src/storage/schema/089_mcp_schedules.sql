ALTER TABLE personal_mcp_key
  DROP CONSTRAINT personal_mcp_key_scopes_check,
  ADD CONSTRAINT personal_mcp_key_scopes_check CHECK (
    cardinality(scopes)>0 AND array_position(scopes, NULL) IS NULL AND
    scopes <@ ARRAY['feed','study','report','project.save','report.create','schedule.read','schedule.draft','schedule.control'] AND
    (NOT ('project.save'=ANY(scopes)) OR 'study'=ANY(scopes)) AND
    (NOT ('report.create'=ANY(scopes)) OR scopes @> ARRAY['study','report']) AND
    (NOT (scopes && ARRAY['schedule.draft','schedule.control']) OR 'schedule.read'=ANY(scopes)) AND
    ((write_confirmed_at IS NOT NULL) = (scopes && ARRAY['project.save','report.create','schedule.draft','schedule.control']))
  );

-- A receipt never stores topics or schedule content. Keep the consumed request
-- identity after deletion so a delayed retry cannot recreate a removed schedule.
CREATE TABLE personal_mcp_schedule_operation (
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  operation_hash text NOT NULL,
  input_hash text NOT NULL,
  schedule_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('create_schedule','edit_schedule','pause_schedule','resume_schedule')),
  result_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, operation_hash)
);
CREATE INDEX personal_mcp_schedule_pauses ON personal_mcp_schedule_operation(user_id,schedule_id,result_version)
  WHERE action='pause_schedule';
