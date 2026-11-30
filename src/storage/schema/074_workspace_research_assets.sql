-- Explicit personal bookmarks; raw archive data stays in the archive.
CREATE TABLE workspace_research_asset (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  resource_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('evidence', 'finding')),
  study_id TEXT NOT NULL REFERENCES report_explore_study(study_id),
  evidence_id TEXT NOT NULL,
  intersection_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  document_id TEXT,
  document_offset INTEGER NOT NULL DEFAULT 0 CHECK (document_offset >= 0),
  search_text TEXT NOT NULL DEFAULT '',
  project_id UUID REFERENCES monitor_project(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, resource_key)
);
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX workspace_research_asset_owner ON workspace_research_asset(user_id, created_at DESC);
