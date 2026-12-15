import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { testDatabase } from "../helpers/database";

test("MCP HTTP handshake and reads against PG16, revocation and expiry", async t => {
  const db = await testDatabase();
  t.after(db.close);
  const email = "member@example.test", password = "fixture-password-123", origin = "http://mcp.test";
  await bootstrapOwner(db.pool, password, email);
  await db.pool.query("UPDATE app_user SET role='viewer' WHERE email=$1",[email]);
  const { rows:[report] } = await db.pool.query(
    `INSERT INTO report_document(owner_user_id,template,title,summary)
     SELECT id,'custom','test','private report' FROM app_user WHERE email=$1 RETURNING id`,[email]);
  const app = await buildApp({pool:db.pool,origin,secureCookies:false,sessionSecret:"mcp-fixture".repeat(4),providers:[],publicRead:true});
  t.after(()=>app.close());
  const url = await app.listen({host:"127.0.0.1",port:0});
  const login = await app.inject({method:"POST",url:"/v1/auth/login",headers:{origin},payload:{email,password}});
  assert.equal(login.statusCode,200,login.body);
  const headers = {origin,cookie:login.headers["set-cookie"]!.toString().split(";")[0]};
  const create = async () => {
    const res = await app.inject({method:"POST",url:"/v1/personal-mcp",headers,
      payload:{label:"client",days:1,scopes:["feed","report"]}});
    assert.equal(res.statusCode,200,res.body);
    return res.json();
  };
  let key = await create();
  const call = (method:string,params:object={},id:number|undefined=1) => fetch(url+"/v1/mcp",{
    method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json, text/event-stream",Authorization:"Bearer "+key.token},
    body:JSON.stringify({jsonrpc:"2.0",id:id || undefined,method,params}),
  });
  const init = await call("initialize",{protocolVersion:"2025-06-18",capabilities:{},clientInfo:{name:"integration",version:"1"}});
  assert.equal((await init.json()).result.protocolVersion,"2025-06-18");
  assert.equal((await call("notifications/initialized",{},0)).status,202);
  assert.deepEqual((await (await call("tools/list")).json()).result.tools.map((x:{name:string})=>x.name),["news","news_item","reports","report","report_runs","report_run"]);
  const tool = async (name:string,args:object={}) => (await (await call("tools/call",{name,arguments:args})).json()).result;
  assert.deepEqual(JSON.parse((await tool("news")).content[0].text).references,[]);
  assert.deepEqual(JSON.parse((await tool("report_runs")).content[0].text).runs,[]);
  assert.equal(JSON.parse((await tool("reports")).content[0].text).reports[0].id,report.id);
  assert.match((await tool("report",report)).content[0].text,/private report/);
  const brief = "/v1/research/brief/report/"+report.id;
  assert.equal((await app.inject({url:brief})).statusCode,401);
  assert.equal((await app.inject({url:brief,headers})).headers["cache-control"],"private, no-store");
  await db.pool.query("UPDATE report_document SET scope_json=$1 WHERE id=$2",[
    {scopes:[{sourceKind:"archive",researchAccess:{archiveSourceId:"removed",onlineDocumentIds:[]}}]},report.id]);
  assert.equal((await tool("report",report)).isError,true);
  assert.equal((await app.inject({url:brief,headers})).statusCode,403);
  const interpret = (auth: Record<string,string>) => app.inject({method:"POST",url:"/v1/assistant/interpret",
    headers: auth, payload:{kind:"report",id:report.id,question:"目前有何结论？"}});
  assert.equal((await interpret({origin})).statusCode,401);
  assert.equal((await interpret(headers)).statusCode,403);
  const revoke = await app.inject({method:"DELETE",url:"/v1/personal-mcp/"+key.id,headers});
  assert.equal(revoke.statusCode,200,revoke.body);
  assert.equal((await call("tools/list")).status,401);
  key=await create();
  await db.pool.query("UPDATE personal_mcp_key SET expires_at=now() WHERE id=$1",[key.id]);
  assert.equal((await call("tools/list")).status,401);
});
