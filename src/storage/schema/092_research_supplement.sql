-- Optional analysis never owns the primary knowledge or its evidence.
CREATE TABLE research_supplement (
  study_id text PRIMARY KEY REFERENCES research_artifact(study_id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('running','failed','ready')),
  linked_study text REFERENCES report_explore_study(study_id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  error_code text
);
CREATE INDEX research_supplement_link ON research_supplement(linked_study);
CREATE INDEX research_artifact_legacy_r4 ON research_artifact((manifest->>'r4Study'));
