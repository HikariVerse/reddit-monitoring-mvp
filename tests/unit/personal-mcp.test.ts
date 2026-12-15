import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import type { Pool } from "pg";
import { registerPersonalMcp } from "../../src/modules/access/personal-mcp";
import type { ArchiveRuntimeFacade } from "../../src/modules/archive-analysis";
import { tokenHash } from "../../src/modules/access/sql";
import { oauthConfig, validCallback } from "../../src/modules/access/mcp-oauth";
import { validScopes } from "../../src/modules/access/mcp-grants";

test("OAuth callbacks, deployment origin and permission dependencies are closed by default",()=>{
  assert.ok(oauthConfig("https://app.example.test").enabled);
  assert.ok(!oauthConfig("http://app.example.test").enabled);
  assert.ok(!oauthConfig("http://localhost.example.test").enabled);
  for (const uri of ["https://client.example.test/return","http://127.0.0.1:4242/return","http://[::1]:9010/callback"])
    assert.ok(validCallback(uri),uri);
  for (const uri of ["javascript:alert(0)","//example.test/return","http://example.test/return",
    "https://client.example.test/cb?next=elsewhere","https://allowed.example.test@other.test/cb",
    "http://localhost.evil.test:1234/cb","https://*.example.test/cb","https://example.test/cb#state",
    "http://127.0.0.1/cb","https://client.example.test/../cb","http://2130706433:4444/cb"])
    assert.ok(!validCallback(uri),uri);
  assert.ok(validScopes(["study","report","report.create"]));
  for(const scopes of [[],["feed","feed"],["project.save"],["study","report.create"],["admin"],["report","report.create"]])
    assert.ok(!validScopes(scopes));
});

test("MCP discovery, report ownership, current source restrictions, export policy and key invalidation", async t => {
  const token = "sift_" + "A".repeat(43);
  const id = "01234567-89ab-4cde-8abc-012345678901";
  let active = true, exportEnabled = true, owner = "viewer1";
  let sources = ["A"];
  const pool = { query(sql:string, values: unknown[]) {
    if (sql.includes("FROM personal_mcp_key")) {
      assert.match(sql,/expires_at>now\(\)/);
      assert.match(sql,/credential_version=u.credential_version/);
      return { rows: active && values[0] === tokenHash(token) ? [{
        id, user_id:"viewer1", scopes:["report"], role:"viewer", allowed_source_ids:null,
      }] : [] };
    }
    if (sql.includes("FROM app_user")) return { rows:[{status:"active",plan_tier:"free"}] };
    if (sql.includes("FROM plan_collection_policy")) return {rows:[{
      plan_tier:"free",allowed_source_ids:sources,export_enabled:exportEnabled,
    }]};
    if (sql.includes("FROM report_document")) return {rows:[{
      id, owner_user_id:owner, title:"private result", summary:"private text",
      scope_json:{scopes:[{sourceLabel:"test",sourceIds:["A"],sourceKind:"pg_content",
        range:{from:"2026-01-01",to:"2026-01-05"},analyzedCount:10,analyzedUnit:"posts",samplingNote:"sample"}]},
      sections_json:[], evidence_json:[], created_at:new Date(),updated_at:new Date(),
    }]};
    throw new Error("unexpected query "+sql);
  }} as unknown as Pool;
  const app = Fastify();
  t.after(()=>app.close());
  registerPersonalMcp(app, pool, {} as ArchiveRuntimeFacade, "http://localhost");
  const send = (method:string, params:object={}, key=token, origin="http://localhost") => app.inject({
    method:"POST",url:"/v1/mcp",headers:{authorization:"Bearer "+key,origin},
    payload:{jsonrpc:"2.0",id:1,method,params},
  });
  assert.equal((await send("initialize")).json().result.serverInfo.name,"siftline");
  assert.equal((await send("tools/list",{},"A".repeat(43))).statusCode,401);
  assert.equal((await send("tools/list",{},token,"https://untrusted.invalid")).statusCode,403);
  assert.deepEqual((await send("tools/list")).json().result.tools.map((tool:{name:string})=>tool.name),["reports","report","report_runs","report_run"]);
  assert.equal((await send("tools/call",{name:"news"})).json().error.code,-32602);
  const read = () => send("tools/call",{name:"report",arguments:{id}});
  const first = await read();
  assert.match(first.body,/private text/);
  assert.match(first.body,/2026-01-01/);
  sources=[];
  assert.equal((await read()).json().result.isError,true);
  assert.doesNotMatch((await read()).body,/private/);
  sources=["A"];
  owner="other";
  assert.equal((await read()).json().result.isError,true);
  exportEnabled=false;
  assert.equal((await read()).statusCode,403);
  active=false;
  assert.equal((await read()).statusCode,401);
});
