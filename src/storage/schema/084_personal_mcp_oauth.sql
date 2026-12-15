-- A public client belongs to a single SIFTLINE account. Removing it revokes
-- all its pending grants, unused codes and issued access tokens atomically.
CREATE TABLE personal_mcp_client (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  label text NOT NULL,
  redirect_uri text NOT NULL,
  resource text NOT NULL,
  scopes text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id, resource)
);

CREATE INDEX personal_mcp_client_owner ON personal_mcp_client(user_id);

CREATE TABLE personal_mcp_flow (
  ticket_hash text PRIMARY KEY,
  client_id uuid NOT NULL REFERENCES personal_mcp_client(id) ON DELETE CASCADE,
  credential_version integer NOT NULL,
  scopes text[] NOT NULL,
  challenge text NOT NULL,
  state text NOT NULL,
  approved_at timestamptz,
  allowed_source_ids uuid[],
  expires_at timestamptz NOT NULL
);

CREATE INDEX personal_mcp_flow_client ON personal_mcp_flow(client_id);
CREATE INDEX personal_mcp_flow_expiry ON personal_mcp_flow(expires_at);

ALTER TABLE personal_mcp_key
  ADD COLUMN oauth_client_id uuid,
  ADD COLUMN oauth_resource text,
  ADD CHECK ((oauth_client_id IS NULL) = (oauth_resource IS NULL)),
  ADD FOREIGN KEY (oauth_client_id, user_id, oauth_resource)
    REFERENCES personal_mcp_client(id, user_id, resource) ON DELETE CASCADE;

CREATE INDEX personal_mcp_key_client ON personal_mcp_key(oauth_client_id) WHERE oauth_client_id IS NOT NULL;
