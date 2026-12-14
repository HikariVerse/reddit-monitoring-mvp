// Use the preview headline only for posts with no author text or title.
// Keep it distinct from a quotation and link to the original post.
export const linkHeadlineJoin = `
  LEFT JOIN LATERAL (
    SELECT left(btrim(m->>'altText'), 240) AS headline
    FROM jsonb_array_elements(c.content_media) WITH ORDINALITY AS links(m,position)
    WHERE NULLIF(btrim(c.title),'') IS NULL AND NULLIF(btrim(c.body_text),'') IS NULL
      AND m->>'type'='link' AND NULLIF(btrim(m->>'altText'),'') IS NOT NULL
    ORDER BY position LIMIT 1
  ) link_preview ON true`;
