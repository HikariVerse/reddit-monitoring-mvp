import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { Actor } from "../../../packages/contracts/src/access";
import type { Filter } from "../../../packages/contracts/src/content";
import type { SavedResearchQuery } from "../../../packages/contracts/src/explore";
import { fail } from "../../shared/errors";
import {
  compileContentFilter, linkHeadlineJoin,
  loadAnnotatedContentByIds,
  type ContentVisibilityResolver,
} from "../content/index";

export async function listSavedQueries(pool: Pool, actor: Actor) {
  return (
    await pool.query(
      "SELECT id,name,query,revision,created_at,updated_at FROM content_saved_query WHERE user_id=$1 ORDER BY updated_at DESC,id DESC LIMIT 100",
      [actor.userId],
    )
  ).rows;
}

export async function saveQuery(pool: Pool, actor: Actor, name: string, filter: Filter | SavedResearchQuery) {
  return (
    await pool.query(
      "INSERT INTO content_saved_query(id,user_id,name,query,created_at,updated_at) VALUES($1,$2,$3,$4,NOW(),NOW()) RETURNING id",
      [randomUUID(), actor.userId, name, filter],
    )
  ).rows[0];
}

export async function listAnnotations(
  pool: Pool,
  actor: Actor,
  resolveContentVisibility?: ContentVisibilityResolver,
  options:{filter?:"all"|"favorite"|"notes"|"history";q?:string;offset?:number;limit?:number}={},
) {
  const compiled=compileContentFilter(actor,{},undefined,{},false,resolveContentVisibility?.(actor));
  const bind=(value:unknown)=>"$"+compiled.values.push(value);
  const user=bind(actor.userId);
  // Old positive-only feedback cannot establish current intent. Never import it
  // automatically. Even an empty annotation is authoritative after cancellation.
  const records=options.filter==="history"
    ? `SELECT f.content_id,false AS favorite,'' AS note,0 AS revision,f.created_at AS updated_at
         FROM feed_user_event f WHERE f.user_id=${user} AND f.event_type='bookmark'
         AND NOT EXISTS(SELECT 1 FROM content_annotation a WHERE a.user_id=f.user_id AND a.content_id=f.content_id)`
    : `SELECT content_id,favorite,note,revision,updated_at FROM content_annotation
         WHERE user_id=${user} AND ${options.filter==="favorite"?"favorite":options.filter==="notes"?"btrim(note)<>''":"(favorite OR btrim(note)<>'')"}`;
  const q=options.q?.trim();
  const match=q ? `AND strpos(lower(concat_ws(' ',a.note,c.title,link_preview.headline,c.body_text,c.external_id)),lower(${bind(q)}))>0` : "";
  const {rows}=await pool.query(
    `SELECT a.*,COALESCE(NULLIF(btrim(c.title),''),link_preview.headline) AS title,c.body_text,c.external_id,
        p.code AS platform,count(*) OVER()::int AS total
      FROM (${records}) a JOIN content c ON c.id=a.content_id JOIN source p ON p.id=c.source_id ${linkHeadlineJoin}
      WHERE ${compiled.text} AND c.availability NOT IN ('deleted','removed') ${match}
      ORDER BY a.updated_at DESC,a.content_id DESC LIMIT ${bind(options.limit??100)} OFFSET ${bind(options.offset??0)}`,
    compiled.values);
  return {annotations:rows.map(({total,...row})=>row),total:rows[0]?.total??0};
}

/** Save the user's visible feed cards without replacing concurrent notes. */
export async function bookmarkFeedContent(
  client: PoolClient,
  actor: Actor,
  ids: string[],
  resolveContentVisibility?: ContentVisibilityResolver,
  expected:Record<string,number>={},
) {
  const visible = await loadAnnotatedContentByIds(client, actor, ids, resolveContentVisibility);
  if (ids.some(id => !visible.has(id))) fail(404, "Content not found");
  const changed=await client.query<{content_id:string}>(
    `INSERT INTO content_annotation AS a (user_id,content_id,favorite,note,created_at,updated_at)
     SELECT $1,id,true,'',NOW(),NOW() FROM UNNEST($2::uuid[]) AS chosen(id)
     WHERE COALESCE(($3::jsonb->>id::text)::int,0)=0
        OR EXISTS(SELECT 1 FROM content_annotation WHERE user_id=$1 AND content_id=chosen.id)
     ORDER BY id ON CONFLICT (user_id,content_id) DO UPDATE SET
       favorite=true,updated_at=NOW(),revision=a.revision+1
     WHERE NOT a.favorite AND a.revision=COALESCE(($3::jsonb->>a.content_id::text)::int,a.revision)
     RETURNING content_id`,[actor.userId,ids,expected]);
  const updated=new Set(changed.rows.map(row=>row.content_id));
  if (Object.keys(expected).some(id=>!updated.has(id))) fail(409,"Annotation changed; reload before saving");
}

export async function updateAnnotation(
  pool: Pool,
  actor: Actor,
  contentId: string,
  favorite: boolean,
  note: string,
  revision: number,
  resolveContentVisibility?: ContentVisibilityResolver,
) {
  if (!(await loadAnnotatedContentByIds(pool, actor, [contentId], resolveContentVisibility)).has(contentId)) {
    fail(404, "Content not found");
  }
  const result = await pool.query(
    `INSERT INTO content_annotation(user_id,content_id,favorite,note,created_at,updated_at)
     SELECT $1,$2,$3,$4,NOW(),NOW() WHERE $5=0 OR EXISTS(SELECT 1 FROM content_annotation WHERE user_id=$1 AND content_id=$2)
     ON CONFLICT(user_id,content_id) DO UPDATE SET favorite=EXCLUDED.favorite,note=EXCLUDED.note,updated_at=NOW(),revision=content_annotation.revision+1 WHERE content_annotation.revision=$5 RETURNING revision`,
    [actor.userId, contentId, favorite, note, revision],
  );
  if (!result.rowCount) fail(409, "Annotation changed; reload before saving");
  return result.rows[0];
}

export async function cleanupProjectAssetsOnDelete(
  client: PoolClient,
  actor: Actor,
  projectId: string,
  keepAssets: boolean,
): Promise<void> {
  if (keepAssets) {
    await client.query(
      `UPDATE workspace_research_asset SET project_id = NULL WHERE project_id = $1`,
      [projectId],
    );
  } else {
    await client.query(
      `DELETE FROM workspace_research_asset WHERE project_id = $1 AND ($2::boolean OR user_id = $3::uuid)`,
      [projectId, actor.role !== "viewer", actor.userId],
    );
  }
}
