CREATE TABLE personal_mcp_key (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  credential_version integer NOT NULL,
  token_hash text UNIQUE NOT NULL,
  label text NOT NULL,
  scopes text[] NOT NULL CHECK (cardinality(scopes)>0 AND scopes <@ ARRAY['feed','study','report']),
  allowed_source_ids uuid[],
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX personal_mcp_owner ON personal_mcp_key(user_id, created_at DESC);
