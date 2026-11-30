-- Exact online input versions are shared by reference, independent of each study's result JSON.
CREATE TABLE report_explore_input_document (
  version_id TEXT PRIMARY KEY CHECK (length(version_id) = 64),
  content_id UUID NOT NULL,
  document_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Current content visibility is rechecked before reading historical versions.
-- No FK to canonical content: derived retention must not prevent source deletion.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX report_explore_input_content ON report_explore_input_document(content_id);

CREATE TABLE report_explore_study_input (
  study_id TEXT PRIMARY KEY REFERENCES report_explore_study(study_id) ON DELETE CASCADE,
  input_digest TEXT NOT NULL CHECK (length(input_digest) = 64),
  metadata_json JSONB NOT NULL,
  version_ids TEXT[] NOT NULL,
  dataset_ids TEXT[] NOT NULL,
  CHECK (cardinality(version_ids) = cardinality(dataset_ids))
);

-- Reports are explicit durable assets. Pin their existing result references without
-- changing any report snapshot, ownership or current source authorization.
WITH roots AS (
  SELECT report.owner_user_id, reference.value->>'studyId' AS study_id,
    reference.value->>'rootStudyId' AS root_id
  FROM report_document report,
    jsonb_array_elements(COALESCE(report.scope_json->'scopes','[]'::jsonb)) reference
  WHERE report.deleted_at IS NULL
), retained AS (
  SELECT owner_user_id,study_id FROM roots WHERE study_id IS NOT NULL
  UNION SELECT owner_user_id,root_id FROM roots WHERE root_id IS NOT NULL
), retained_tree AS (
  SELECT owner_user_id,study_id FROM retained
  UNION SELECT parent.owner_user_id,child.value->'study'->>'studyId'
    FROM report_explore_study parent JOIN retained USING(owner_user_id,study_id),
      jsonb_array_elements(COALESCE(parent.response_json->'platformStudies','[]'::jsonb)) child
)
UPDATE report_explore_study study SET expires_at='infinity'
WHERE EXISTS (SELECT 1 FROM retained_tree
  WHERE retained_tree.owner_user_id=study.owner_user_id AND retained_tree.study_id=study.study_id);
