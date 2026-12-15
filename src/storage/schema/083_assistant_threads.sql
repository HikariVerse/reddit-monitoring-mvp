-- Only prompts, whitelisted paths, tool plans and object identifiers are kept here.
-- Business results and model excerpts must always be read under current permissions.
CREATE TABLE assistant_thread (
  id uuid PRIMARY KEY,
  owner_user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_user_id, id)
);
CREATE INDEX assistant_thread_activity ON assistant_thread(owner_user_id, updated_at DESC);
CREATE TABLE assistant_turn (
  id uuid PRIMARY KEY,
  owner_user_id uuid NOT NULL,
  thread_id uuid NOT NULL,
  question text NOT NULL CHECK (length(question) BETWEEN 1 AND 600),
  page_path text NOT NULL CHECK (length(page_path)<=4096),
  plan jsonb NOT NULL,
  receipts jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(owner_user_id,thread_id) REFERENCES assistant_thread(owner_user_id,id) ON DELETE CASCADE
);
CREATE INDEX assistant_turn_history ON assistant_turn(thread_id,created_at DESC);
