CREATE TABLE IF NOT EXISTS report_mail (
  run_id UUID NOT NULL REFERENCES report_run(id) ON DELETE CASCADE,
  recipient_hash TEXT NOT NULL,
  report_version INTEGER NOT NULL,
  template_version INTEGER NOT NULL,
  preview_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sending','accepted','failed','unknown')),
  receipt TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (run_id, recipient_hash)
);
