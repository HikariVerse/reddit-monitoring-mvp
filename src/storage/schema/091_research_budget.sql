ALTER TABLE research_step
 ADD COLUMN micro_cny integer NOT NULL DEFAULT 0 CHECK(micro_cny>=0),
 ADD COLUMN tokens integer NOT NULL DEFAULT 0 CHECK(tokens>=0),
 ADD COLUMN sent_keys text[] NOT NULL DEFAULT ARRAY[]::text[];
CREATE UNIQUE INDEX research_artifact_run ON research_artifact(origin_run_id) WHERE origin_run_id IS NOT NULL;
