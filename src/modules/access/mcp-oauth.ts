import { randomBytes, randomUUID, createHash } from "node:crypto";
import { Type } from "@sinclair/typebox";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { ParamsId } from "../../../packages/contracts/src/common";
import { transaction } from "../../storage/db";
import { AppError, fail } from "../../shared/errors";
import { checkMcpGrant, McpScopes, scopeNames, validScopes } from "./mcp-grants";
import { tokenHash } from "./sql";

const base = "/v1/mcp/oauth";
const metadata = "/.well-known/oauth-protected-resource/api/v1/mcp";
const publicRoute = { auth: { access:"public" } } as const;
const browser = { auth: { access:"viewer_write", browserOnly:true } } as const;
const submission = { auth: { access:"authenticated", credentialSubmission:true } } as const;
const id = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const nonce = () => randomBytes(32).toString("base64url");
const digest = (value:string) => createHash("sha256").update(value).digest("base64url");
const loopback = (url:URL) => ["127.0.0.1","[::1]","localhost"].includes(url.hostname);
const ticket = Type.Object({ ticket: Type.String({ pattern:"^[A-Za-z0-9_-]{43}$" }) });
const client = Type.Object({
  label: Type.String({ minLength:1, maxLength:60, pattern:"\\S" }),
  redirectUri: Type.String({ minLength:1, maxLength:512 }),
  scopes: McpScopes,
}, {additionalProperties:false});

export function validCallback(value:string) {
  if (!URL.canParse(value) || /[\\?#*@\s]/.test(value)) return false;
  const url = new URL(value);
  if (url.href !== value || url.username || url.password || url.pathname === "/") return false;
  return url.protocol === "https:" || (url.protocol === "http:" && loopback(url) && !!url.port);
}

// OAuth fields must be scalar and unambiguous, including percent-encoded names.
function parameters(values:URLSearchParams, fields:string[]) {
  const entries = [...values];
  if (entries.some(([key,value])=>!fields.includes(key) || !value || /[\u0000-\u001f\u007f]/.test(value))
      || new Set(values.keys()).size !== entries.length) return null;
  return Object.fromEntries(entries);
}

export function oauthConfig(origin:string) {
  const url = new URL(origin);
  const local = loopback(url);
  return {
    enabled: url.protocol === "https:" || (local && url.protocol === "http:" && process.env.NODE_ENV !== "production"),
    local, resource:origin+"/api/v1/mcp", metadata:origin+metadata,
  };
}

export function registerMcpOAuth(app: FastifyInstance, pool: Pool, origin:string) {
  const api = app.withTypeProvider<TypeBoxTypeProvider>();
  const { enabled, local, resource } = oauthConfig(origin);
  const requireEnabled = () => { if (!enabled) fail(404, "OAuth requires an HTTPS deployment or a local development origin"); };

  api.get(metadata,{config:publicRoute},async()=>{
    requireEnabled();
    // The resource does not advertise a blanket list of write scopes. A client
    // requests the subset it needs from its registration.
    return {resource, authorization_servers:[origin], bearer_methods_supported:["header"], resource_name:"SIFTLINE"};
  });
  api.get("/.well-known/oauth-authorization-server",{config:publicRoute},async()=>{
    requireEnabled();
    return {issuer:origin, authorization_endpoint:resource+"/oauth/authorize", token_endpoint:resource+"/oauth/token",
      revocation_endpoint:resource+"/oauth/revoke", response_types_supported:["code"], grant_types_supported:["authorization_code"],
      code_challenge_methods_supported:["S256"], token_endpoint_auth_methods_supported:["none"],
      revocation_endpoint_auth_methods_supported:["none"], scopes_supported:scopeNames};
  });

  api.get(base+"/clients",{config:browser},async req=>{
    const { rows } = await pool.query(
      `SELECT id,label,scopes,redirect_uri AS "redirectUri",resource FROM personal_mcp_client
       WHERE user_id=$1 ORDER BY created_at DESC`,[req.actor!.userId]);
    return {enabled,local,resource,clients:rows};
  });
  api.post(base+"/clients",{config:browser,schema:{body:client}},async req=>{
    requireEnabled();
    const {label,redirectUri,scopes} = req.body;
    if (!validCallback(redirectUri)) fail(400,"请填写完整 HTTPS 回调地址，或使用带端口的本机回环地址。请移除查询参数与片段。");
    if (!validScopes(scopes)) fail(400,"请核对读写范围。");
    const clientId = randomUUID();
    await pool.query(
      `INSERT INTO personal_mcp_client(id,user_id,label,redirect_uri,resource,scopes) VALUES ($1,$2,$3,$4,$5,$6)`,
      [clientId,req.actor!.userId,label.trim(),redirectUri,resource,scopes]);
    return {clientId};
  });
  api.delete(base+"/clients/:id",{config:browser,schema:{params:ParamsId}},async req=>{
    const result = await pool.query("DELETE FROM personal_mcp_client WHERE id=$1 AND user_id=$2",[req.params.id,req.actor!.userId]);
    if (!result.rowCount) fail(404,"Client not found");
    return {revoked:true};
  });

  api.get(base+"/authorize",{config:publicRoute},async(req,reply)=>{
    requireEnabled();
    reply.header("Referrer-Policy","no-referrer");
    const p = parameters(new URL(req.url,origin).searchParams,["client_id","response_type","redirect_uri","scope",
      "code_challenge","code_challenge_method","state","resource"]);
    if (!p || !id.test(p.client_id) || p.response_type!=="code" || p.resource!==resource ||
      p.code_challenge_method!=="S256" || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge) ||
      !p.state || p.state.length>512 || !p.redirect_uri) return reply.code(400).send({error:"invalid_request"});
    const scopes = (p.scope ?? "feed").split(" ");
    if (!validScopes(scopes)) return reply.code(400).send({error:"invalid_scope"});
    const request = nonce();
    // Keep the authorization request on the server. A browser sees only a
    // short-lived opaque identifier until the account owner makes a decision.
    const result = await pool.query(
      `INSERT INTO personal_mcp_flow(ticket_hash,client_id,credential_version,scopes,challenge,state,expires_at)
       SELECT $1,c.id,u.credential_version,$2,$3,$4,now()+interval '10 minutes'
       FROM personal_mcp_client c JOIN app_user u ON c.user_id=u.id
       WHERE c.id=$5 AND c.redirect_uri=$6 AND c.resource=$7 AND c.scopes @> $2::text[] AND u.status='active'`,
      [tokenHash(request),scopes,p.code_challenge,p.state,p.client_id,p.redirect_uri,resource]);
    if (!result.rowCount) return reply.code(400).send({error:"invalid_request"});
    await pool.query("DELETE FROM personal_mcp_flow WHERE expires_at<=now()");
    return reply.redirect(origin+"/settings?tab=mcp&authorize="+request,303);
  });

  const pending = `SELECT c.id,c.label,c.redirect_uri AS "redirectUri",f.scopes,f.state
      FROM personal_mcp_flow f JOIN personal_mcp_client c ON c.id=f.client_id JOIN app_user u ON u.id=c.user_id
      WHERE f.ticket_hash=$1 AND c.user_id=$2 AND c.resource=$3 AND u.status='active'
        AND f.credential_version=u.credential_version AND f.approved_at IS NULL AND f.expires_at>clock_timestamp()`;
  api.get(base+"/requests/:ticket",{config:browser,schema:{params:ticket}},async req=>{
    requireEnabled();
    const {rows:[row]} = await pool.query(pending,[tokenHash(req.params.ticket),req.actor!.userId,resource]);
    if (!row) fail(404,"请求已失效，或登录账户与客户端不匹配。");
    return {label:row.label,clientId:row.id,redirectUri:row.redirectUri,scopes:row.scopes,account:req.actor!.email,resource};
  });
  api.post(base+"/requests/:ticket",{config:browser,schema:{params:ticket,body:Type.Object({
    approve: Type.Boolean(), confirmWrites: Type.Optional(Type.Literal(true)),
  },{additionalProperties:false})}},async(req,reply)=>{
    requireEnabled();
    reply.header("Cache-Control","private, no-store");
    const actor=req.actor!, hash=tokenHash(req.params.ticket);
    return transaction(pool,async db=>{
      const {rows:[row]} = await db.query(pending+" FOR UPDATE OF f",[hash,actor.userId,resource]);
      if (!row) fail(404,"请求已失效，或登录账户与客户端不匹配。");
      const callback = new URL(row.redirectUri);
      callback.searchParams.set("state",row.state);
      callback.searchParams.set("iss",origin);
      if (!req.body.approve) {
        await db.query("DELETE FROM personal_mcp_flow WHERE ticket_hash=$1",[hash]);
        callback.searchParams.set("error","access_denied");
      } else {
        const {sources} = await checkMcpGrant(db,actor,row.scopes,Boolean(req.body.confirmWrites));
        const code = nonce();
        await db.query(
          `UPDATE personal_mcp_flow SET ticket_hash=$2, approved_at=clock_timestamp(),allowed_source_ids=$3,
             expires_at=clock_timestamp()+interval '90 seconds' WHERE ticket_hash=$1`,
          [hash,tokenHash(code),sources]);
        callback.searchParams.set("code",code);
      }
      return {redirect:callback.href};
    });
  });


  // Only this encapsulated plugin accepts form bodies. Never authorize the
  // exchange or revocation with a browser cookie or a Machine Key.
  app.register(async oauth=>{
    oauth.addContentTypeParser("application/x-www-form-urlencoded",{parseAs:"string"},(_,body,done)=>{
      done(null,new URLSearchParams(String(body)));
    });
    oauth.post(base+"/token",{config:submission,bodyLimit:8192},async(req,reply)=>{
      requireEnabled();
      reply.header("Cache-Control","no-store").header("Pragma","no-cache");
      const p = parameters(req.body as URLSearchParams,["client_id","grant_type","code","redirect_uri","code_verifier","resource"]);
      if (!p || req.headers.authorization || !id.test(p.client_id) || p.grant_type!=="authorization_code" ||
        p.resource!==resource || !p.redirect_uri || !/^[a-zA-Z0-9._~-]{43,128}$/.test(p.code_verifier) ||
        !/^[a-zA-Z0-9_-]{43}$/.test(p.code)) return reply.code(400).send({error:"invalid_request"});
      const result = await transaction(pool, async db=>{
        const {rows:[row]} = await db.query(
          `DELETE FROM personal_mcp_flow f USING personal_mcp_client c,app_user u
            WHERE f.client_id=c.id AND c.user_id=u.id AND f.ticket_hash=$1 AND c.id=$2
              AND c.redirect_uri=$3 AND c.resource=$4 AND f.challenge=$5
              AND f.approved_at IS NOT NULL AND f.expires_at>clock_timestamp()
              AND f.credential_version=u.credential_version AND u.status='active' AND c.scopes @> f.scopes
            RETURNING c.label,c.user_id,u.role,f.credential_version,f.allowed_source_ids,f.scopes`,
          [tokenHash(p.code),p.client_id,p.redirect_uri,resource,digest(p.code_verifier)]);
        if (!row) return null;
        const {write,sources} = await checkMcpGrant(db,{
          userId:row.user_id,role:row.role,allowedSourceIds:row.allowed_source_ids,
        },row.scopes,true);
        const token = "sift_"+nonce();
        await db.query(
          `INSERT INTO personal_mcp_key(id,user_id,credential_version,token_hash,label,scopes,expires_at,
              allowed_source_ids,write_confirmed_at,oauth_client_id,oauth_resource)
           VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '1 hour',$7,CASE WHEN $8 THEN now() END,$9,$10)`,
          [randomUUID(),row.user_id,row.credential_version,tokenHash(token),row.label,row.scopes,sources,write,p.client_id,resource]);
        return {access_token:token,token_type:"Bearer",expires_in:3600,scope:row.scopes.join(" ")};
      }).catch(e=>{
        if (e instanceof AppError && e.statusCode<500) return null;
        throw e;
      });
      if (!result) return reply.code(400).send({error:"invalid_grant"});
      return result;
    });
    oauth.post(base+"/revoke",{config:submission,bodyLimit:4096},async(req,reply)=>{
      requireEnabled();
      const p = parameters(req.body as URLSearchParams,["client_id","token","token_type_hint"]);
      if (!p || req.headers.authorization || !id.test(p.client_id) || !p.token) return reply.code(400).send({error:"invalid_request"});
      await pool.query("DELETE FROM personal_mcp_key WHERE oauth_client_id=$1 AND token_hash=$2 AND oauth_resource=$3",
        [p.client_id,tokenHash(p.token),resource]);
      return reply.code(200).send();
    });
  });
}
