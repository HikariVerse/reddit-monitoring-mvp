-- Scoped, short-lived consent for the exact saved plan. Never store a browser token.
ALTER TABLE assistant_turn
  ADD COLUMN execution jsonb,
  ADD COLUMN execution_session_id uuid,
  ADD COLUMN execution_role text,
  ADD COLUMN execution_sources text[],
  ADD COLUMN execution_expires_at timestamptz,
  ADD COLUMN execution_due_at timestamptz,
  ADD COLUMN execution_lease uuid,
  ADD CONSTRAINT assistant_execution_state CHECK (
    (execution IS NULL AND execution_due_at IS NULL) OR
    (execution->>'state'='running' AND execution_due_at IS NOT NULL AND execution_session_id IS NOT NULL AND execution_expires_at IS NOT NULL) OR
    (execution->>'state' IN ('paused','stopped','completed') AND execution_due_at IS NULL)
  );
CREATE INDEX assistant_turn_due ON assistant_turn(execution_due_at) WHERE execution_due_at IS NOT NULL;
