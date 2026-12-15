import type { Pool } from 'pg';
import type { ExploreStudyStore } from '../archive-analysis/index';

type History = NonNullable<ExploreStudyStore['recentProjectStudies']>;

// Reading a comparison should not transfer or parse several full panel graphs.
// Select the five newest candidates before expanding per-platform summaries.
export function recentProjectStudies(pool:Pool):History {
  return async (projectId,ownerUserId)=>{
    const {rows}=await pool.query<Awaited<ReturnType<History>>[number]>(`
      WITH candidates AS MATERIALIZED (
        SELECT study_id, project_id, archive_ref_id, source_mode, request_json, response_json, created_at
        FROM report_explore_study WHERE project_id=$1 AND owner_user_id=$2 AND expires_at>NOW()
        ORDER BY created_at DESC, study_id LIMIT 5
      )
      SELECT study_id AS "studyId", project_id AS "projectId", archive_ref_id AS "archiveRefId", source_mode AS "sourceMode",
        request_json AS request, jsonb_build_object(
          'query', response_json->'query', 'generatedAt', response_json->'generatedAt',
          'sourceProfile',response_json->'sourceProfile',
          'platformStudies',(SELECT jsonb_agg(jsonb_build_object(
            'platform',part->'platform','sourceProfile',part#>'{study,sourceProfile}'
          )) FROM jsonb_array_elements(response_json->'platformStudies') part)
        ) AS response
      FROM candidates ORDER BY created_at DESC,study_id`, [projectId,ownerUserId]);
    return rows;
  };
}
