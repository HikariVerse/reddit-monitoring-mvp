import { Type } from "@sinclair/typebox";
import type { Pool } from "pg";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Actor } from "../../../packages/contracts/src/access";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import { ParamsId } from "../../../packages/contracts/src/common";
import { ResearchFilter } from "../../../packages/contracts/src/content";
import { SavedResearchQuery } from "../../../packages/contracts/src/explore";
import { ResearchAssetInput } from "../../../packages/contracts/src/workspace";
import { AppError, fail } from "../../shared/errors";
import { compileContentFilter, loadAnnotatedContentByIds, type ContentVisibilityResolver } from "../content/index";
import { listAnnotations, listSavedQueries, saveQuery, updateAnnotation } from "./sql";
import { listResearchAssets, saveResearchAsset, type AssetResearchRuntime } from "./research-assets";
import { assertProjectWritable } from "../projects/index";

export async function workspaceRoutes(
  app: FastifyInstance,
  pool: Pool,
  resolveContentVisibility?: ContentVisibilityResolver,
  research?: AssetResearchRuntime,
  refreshActor?: (request: FastifyRequest) => Promise<Actor>,
) {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  const readAuth = { auth: { access: "authenticated" as const } };
  const writeAuth = { auth: { access: "viewer_write" as const } };

  api.get("/v1/workspace/assets", { config: { auth: { access: "authenticated", browserOnly: true } }, schema: { querystring: Type.Object({
    q: Type.Optional(Type.String({ maxLength: 256 })), kind: Type.Optional(Type.Union([Type.Literal('evidence'), Type.Literal('finding')])),
    offset: Type.Optional(Type.Integer({ minimum: 0, maximum: 100000 })), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
  }, { additionalProperties: false }) } }, async (request) => {
    if (!research) return { assets: [], unavailable: 0 };
    const result = await listResearchAssets(pool, research, request.actor!, request.query);
    const current = await refreshActor?.(request) ?? request.actor!;
    // Recheck source access after potentially replaying expired archive evidence.
    const authorized = [];
    for (const asset of result.assets) {
      try { await research.loadStudy(current, asset.studyId); authorized.push(asset); }
      catch (error) { if (!(error instanceof AppError) || ![403, 404, 409, 503].includes(error.statusCode)) throw error; }
    }
    if (authorized.length !== result.assets.length) return listResearchAssets(pool, research, current, request.query);
    return { ...result, assets: authorized };
  });
  api.post("/v1/workspace/assets", {
    config: { auth: { access: "viewer_write", browserOnly: true } }, schema: { body: ResearchAssetInput },
  }, async (request) => {
    if (!research) fail(503, "study_store_unavailable");
    return saveResearchAsset(pool, research, request.actor!, request.body);
  });
  api.patch("/v1/workspace/assets/:id", {
    config: { auth: { access: "viewer_write", browserOnly: true } },
    schema: { params: ParamsId, body: Type.Object({ projectId: Type.Union([ParamsId.properties.id, Type.Null()]) }, { additionalProperties: false }) },
  }, async (request) => {
    if (request.body.projectId) await assertProjectWritable(pool, request.actor!, request.body.projectId);
    const result = await pool.query("UPDATE workspace_research_asset SET project_id=$3 WHERE id=$1 AND user_id=$2 RETURNING id",
      [request.params.id, request.actor!.userId, request.body.projectId]);
    if (!result.rowCount) fail(404, "asset_not_found");
    return { updated: true };
  });
  api.delete("/v1/workspace/assets/:id", {
    config: { auth: { access: "viewer_write", browserOnly: true } }, schema: { params: ParamsId },
  }, async (request) => {
    await pool.query("DELETE FROM workspace_research_asset WHERE id=$1 AND user_id=$2", [request.params.id, request.actor!.userId]);
    return { deleted: true };
  });

  api.get("/v1/workspace/queries", { config: readAuth }, async (request) => ({
    queries: await listSavedQueries(pool, request.actor!),
  }));

  api.post(
    "/v1/workspace/queries",
    {
      config: writeAuth,
      schema: {
        body: Type.Object(
          {
            name: Type.String({ minLength: 1, maxLength: 100 }),
            filter: Type.Union([ResearchFilter, SavedResearchQuery]),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request) => {
      const { name, filter } = request.body;
      if ("kind" in filter && filter.kind === "research") {
        if (filter.fromDate && filter.toDate && filter.fromDate > filter.toDate ||
            [filter.fromDate, filter.toDate].some(date => date && (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date))) {
          fail(422, "invalid_research_window");
        }
      } else {
        compileContentFilter(request.actor!, filter);
      }
      return saveQuery(pool, request.actor!, name, filter);
    },
  );

  api.delete(
    "/v1/workspace/queries/:id",
    { config: writeAuth, schema: { params: ParamsId } },
    async (request) => {
      await pool.query("DELETE FROM content_saved_query WHERE id=$1 AND user_id=$2", [
        request.params.id,
        request.actor!.userId,
      ]);
      return { deleted: true };
    },
  );

  // Only return state for cards the browser is displaying. No private notes or bodies.
  api.post("/v1/workspace/bookmark-states",{
    config:{auth:{access:"authenticated",browserOnly:true}},
    schema:{body:Type.Object({ids:Type.Array(ParamsId.properties.id,{minItems:1,maxItems:1000,uniqueItems:true})},{additionalProperties:false})},
  },async (request,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const actor=request.actor!;
    const compiled=compileContentFilter(actor,{},undefined,{},false,resolveContentVisibility?.(actor));
    const user=compiled.values.push(actor.userId);
    const ids=compiled.values.push(request.body.ids);
    const {rows}=await pool.query(
      `SELECT a.content_id,a.favorite,a.revision FROM content_annotation a
       JOIN content c ON c.id=a.content_id JOIN source p ON p.id=c.source_id
       WHERE a.user_id=$${user} AND a.content_id=ANY($${ids}::uuid[]) AND ${compiled.text}
         AND c.availability NOT IN ('removed','deleted')`,compiled.values);
    return {states:rows};
  });

  api.get("/v1/workspace/annotations", {
    config:readAuth,
    schema:{querystring:Type.Object({
      q:Type.Optional(Type.String({maxLength:256})),
      filter:Type.Optional(Type.Union([Type.Literal("all"),Type.Literal("favorite"),Type.Literal("notes"),Type.Literal("history")])),
      limit:Type.Optional(Type.Integer({minimum:1,maximum:100})),
      offset:Type.Optional(Type.Integer({minimum:0,maximum:1000000})),
    },{additionalProperties:false})},
  }, async (request,reply)=>{
    reply.header("Cache-Control","private, no-store");
    return listAnnotations(pool,request.actor!,resolveContentVisibility,request.query);
  });

  api.get(
    "/v1/workspace/annotations/:id",
    { config: readAuth, schema: { params: ParamsId } },
    async (request,reply) => {
      reply.header("Cache-Control","private, no-store");
      const {rows:[annotation]}=await pool.query(
        "SELECT favorite,note,revision FROM content_annotation WHERE user_id=$1 AND content_id=$2",
        [request.actor!.userId,request.params.id]);
      if (!annotation) return {annotation:null};
      const visible=await loadAnnotatedContentByIds(pool,request.actor!,[request.params.id],resolveContentVisibility);
      if (!visible.size) fail(404,"Content not found");
      return {annotation};
    },
  );

  api.put(
    "/v1/workspace/annotations/:id",
    {
      config: writeAuth,
      schema: {
        params: ParamsId,
        body: Type.Object(
          {
            favorite: Type.Boolean(),
            note: Type.String({ maxLength: 2000 }),
            revision: Type.Integer({ minimum: 0 }),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request) =>
      updateAnnotation(
        pool,
        request.actor!,
        request.params.id,
        request.body.favorite,
        request.body.note,
        request.body.revision,
        resolveContentVisibility,
      ),
  );
}
