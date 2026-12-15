ALTER TABLE personal_mcp_key
  ADD COLUMN write_confirmed_at timestamptz,
  ADD COLUMN last_write_at timestamptz,
  DROP CONSTRAINT personal_mcp_key_scopes_check,
  ADD CONSTRAINT personal_mcp_key_scopes_check CHECK (
    cardinality(scopes)>0 AND array_position(scopes, NULL) IS NULL AND
    scopes <@ ARRAY['feed','study','report','project.save','report.create'] AND
    (NOT ('project.save'=ANY(scopes)) OR 'study'=ANY(scopes)) AND
    (NOT ('report.create'=ANY(scopes)) OR scopes @> ARRAY['study','report']) AND
    ((write_confirmed_at IS NOT NULL) = (scopes && ARRAY['project.save','report.create']))
  );
