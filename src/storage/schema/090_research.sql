-- DRAFT ONLY. Verify the next available prefix on the target branch before use.
-- No changes to report_run state enums or older snapshots.
CREATE TABLE research_step (
    run_id uuid NOT NULL REFERENCES report_run(id) ON DELETE CASCADE,
    step_key text NOT NULL,
    input_digest text NOT NULL CHECK (length(input_digest)=64),
    attempt smallint NOT NULL DEFAULT 1 CHECK(attempt > 0),
    state text NOT NULL CHECK(state IN ('pending','reserved','running','succeeded','rejected','uncertain','canceled')),
    usage_id uuid UNIQUE REFERENCES report_model_usage(id),
    payload jsonb,
    reason_code text,
    expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (run_id, step_key, attempt)
);
CREATE UNIQUE INDEX research_step_live ON research_step(run_id,step_key)
    WHERE state IN ('pending','reserved','running','succeeded','uncertain');
CREATE INDEX research_step_expiry ON research_step(expires_at) WHERE payload IS NOT NULL;
CREATE TABLE research_artifact (
    study_id text PRIMARY KEY REFERENCES report_explore_study(study_id) ON DELETE CASCADE,
    origin_run_id uuid REFERENCES report_run(id) ON DELETE SET NULL,
    parent_study_id text REFERENCES report_explore_study(study_id) ON DELETE SET NULL,
    schema_version text NOT NULL,
    engine_version text NOT NULL,
    acl_digest text NOT NULL CHECK(length(acl_digest)=64),
    input_digest text NOT NULL CHECK(length(input_digest)=64),
    result_digest text NOT NULL CHECK(length(result_digest)=64),
    disposition text NOT NULL CHECK(disposition IN ('approved','partial','blocked')),
    manifest jsonb NOT NULL,
    knowledge jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (parent_study_id IS DISTINCT FROM study_id)
);
CREATE INDEX research_artifact_digest ON research_artifact(acl_digest,input_digest,engine_version);
CREATE TABLE research_point (
    study_id text NOT NULL REFERENCES research_artifact(study_id) ON DELETE CASCADE,
    evidence_id text NOT NULL CHECK(length(evidence_id) BETWEEN 4 AND 128),
    operator text NOT NULL,
    cell_key text NOT NULL,
    filter_digest text NOT NULL CHECK(length(filter_digest)=64),
    thread_count integer NOT NULL CHECK(thread_count>0),
    source_keys text[] NOT NULL,
    fact_keys text[] NOT NULL,
    PRIMARY KEY (study_id,evidence_id),
    UNIQUE(study_id,operator,filter_digest,cell_key),
    CHECK(cardinality(source_keys)>=thread_count AND cardinality(fact_keys)>=cardinality(source_keys))
);
