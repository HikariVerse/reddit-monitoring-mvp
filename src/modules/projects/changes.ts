import type { Pool } from 'pg';
import type { Actor } from '../../../packages/contracts/src/access';
import type { ProjectChangeQuery, ProjectChanges } from '../../../packages/contracts/src/project-changes';
import { fail } from '../../shared/errors';
import { compileContentFilter, contentSourceTables, contentTables } from '../content/index';
import { contentVisibility } from '../collection/index';
import { resolveProjectScope } from './sql';

export async function projectChanges(pool:Pool, actor:Actor, id:string, query:ProjectChangeQuery):Promise<ProjectChanges> {
  const from = Date.parse(query.from), to = Date.parse(query.to);
  const span = to - from;
  if (!Number.isFinite(span) || span <= 0 || span > 366*86400000 || to > Date.now()+60000) {
    fail(422,'invalid_project_window');
  }
  const project = await resolveProjectScope(pool,actor,id);
  const membership = 'batchMembership' in project ? project.batchMembership : undefined;
  const compiled = compileContentFilter(actor,{},membership ? undefined : project.source_ids,
    project.filter,false,membership ?? contentVisibility(actor));
  const values = [...compiled.values];
  const bind = (v:unknown) => '$'+values.push(v);
  const start = bind(new Date(from)), end = bind(new Date(to)), prior = bind(new Date(from-span));
  // The same post can appear in several enabled batches, or be rediscovered
  // through several sources. Filter by the earliest authorized appearance BEFORE
  // applying the window, so an older occurrence cannot inflate the new counts.
  const joins = membership ? `
    JOIN collection_batch_item i ON i.content_id=c.id
    JOIN collection_batch b ON b.id=i.batch_id AND b.collection_source_id=d.collection_source_id
      AND b.discarded_at IS NULL
      ${actor.role==='viewer' ? "AND (b.visibility='shared' OR b.created_by_user_id="+bind(actor.userId)+"::uuid)" : ''}
    JOIN monitor_project_batch pb ON pb.batch_id=b.id AND pb.project_id=${bind(id)}::uuid AND pb.status='enabled'` : '';
  const arrival = membership ? 'GREATEST(pb.added_at,d.first_fetched_at)' : 'd.first_fetched_at';
  const {rows:[data]} = await pool.query<Pick<ProjectChanges,'items'|'platforms'|'current'|'previous'|'published'|'older'|'undated'|'count'>>(`
    WITH visible AS (
      SELECT c.id,p.code AS platform,c.created_at_source AS published, MIN(${arrival}) AS arrived
      FROM ${compiled.needsSearchDocument ? contentTables : contentSourceTables}
      JOIN content_discovery d ON d.content_id=c.id
      JOIN collection_source cs ON cs.id=d.collection_source_id
      ${joins}
      WHERE ${compiled.text} AND ${compiled.discovery}
        AND c.availability NOT IN ('removed','deleted')
      GROUP BY c.id,p.code,c.created_at_source
      HAVING MIN(${arrival}) >= ${prior}::timestamptz AND MIN(${arrival}) < ${end}::timestamptz
    ), scoped AS MATERIALIZED (
      SELECT *, CASE WHEN arrived < ${start}::timestamptz THEN 'previous'
        WHEN published IS NULL OR published >= ${end}::timestamptz THEN 'undated'
        WHEN published < ${start}::timestamptz THEN 'older'
        ELSE 'published' END AS category FROM visible
    ), platforms AS (
      SELECT platform, COUNT(*) FILTER (WHERE category <> 'previous')::int AS current,
        COUNT(*) FILTER (WHERE category='previous')::int AS previous
      FROM scoped GROUP BY platform
    ), selected AS (
      SELECT * FROM scoped WHERE ${query.category==='all' ? "category<>'previous'" : 'category='+bind(query.category)}
    ), page AS (
      SELECT * FROM selected ORDER BY arrived DESC,id DESC LIMIT 6 OFFSET ${bind(query.offset)}
    )
    SELECT COUNT(*) FILTER (WHERE category<>'previous')::int AS current,
      COUNT(*) FILTER (WHERE category='previous')::int AS previous,
      COUNT(*) FILTER (WHERE category='published')::int AS published,
      COUNT(*) FILTER (WHERE category='older')::int AS older,
      COUNT(*) FILTER (WHERE category='undated')::int AS undated,
      (SELECT COUNT(*)::int FROM selected) AS count,
      COALESCE((SELECT jsonb_agg(platforms ORDER BY current DESC,platform) FROM platforms),'[]') AS platforms,
      COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id',page.id,'platform',page.platform,'published',page.published,'arrived',page.arrived,'kind',c.kind,
        'label',LEFT(COALESCE(NULLIF(btrim(c.title),''),c.body_text,''),150)) ORDER BY page.arrived DESC,page.id DESC)
        FROM page JOIN content c ON c.id=page.id),'[]') AS items
    FROM scoped`,values);
  return {...data,from:new Date(from).toISOString(),to:new Date(to).toISOString(),
    previousFrom:new Date(from-span).toISOString(),batchMode:Boolean(membership)};
}
