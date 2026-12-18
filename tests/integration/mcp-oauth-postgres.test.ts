import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { buildApp } from "../../apps/api/src/app";
import { bootstrapOwner } from "../../src/modules/access/sql";
import { testDatabase } from "../helpers/database";

test("MCP SDK OAuth discovery, consent, exact PKCE binding and self-service revocation", async t=>{
  const db=await testDatabase();
  const email="oauth@example.test", password="local-oauth-test-fixture";
  await bootstrapOwner(db.pool,password,email);
  const server=createServer();
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const address=server.address();
  assert.ok(address && typeof address!=="string");
  const origin="http://127.0.0.1:"+address.port;
  const app=await buildApp({pool:db.pool,origin,secureCookies:false,sessionSecret:"oauth-local-fixture".repeat(3),
    providers:[],publicRegistration:true,rateLimitMax:500});
  t.after(async()=>{server.close(); await app.close(); await db.close();});
  // Match the production proxy: /api is stripped, /.well-known is forwarded intact.
  server.on("request",async(req,res)=>{
    const payload:Buffer[]=[];
    for await(const chunk of req) payload.push(chunk);
    const result=await app.inject({method:req.method==="POST"?"POST":"GET",headers:req.headers,
      url:req.url!.replace(/^\/api\//,"/"),payload:payload.length?Buffer.concat(payload):undefined});
    res.writeHead(result.statusCode,result.headers);
    res.end(result.rawPayload);
  });
  const login=async(email:string)=>{
    const login=await app.inject({method:"POST",url:"/v1/auth/login",headers:{origin},payload:{email,password}});
    assert.equal(login.statusCode,200,login.body);
    return {origin,cookie:login.headers["set-cookie"]!.toString().split(";")[0]};
  };
  const headers=await login(email);
  const other="another@example.test";
  await app.inject({method:"POST",url:"/v1/auth/register",headers:{origin},payload:{email:other,password}});
  const otherHeaders=await login(other);
  const resource=origin+"/api/v1/mcp";
  const discovery={method:"POST",url:"/v1/mcp",payload:{jsonrpc:"2.0",method:"initialize",id:1}} as const;
  const challenge=await app.inject({...discovery,headers:{cookie:headers.cookie}});
  assert.equal(challenge.statusCode,401);
  assert.equal(challenge.headers["www-authenticate"],'Bearer resource_metadata="'+origin+'/.well-known/oauth-protected-resource/api/v1/mcp"');
  assert.equal((await app.inject({...discovery,headers:{origin:"https://other.test"}})).statusCode,403);
  const base="/v1/mcp/oauth";
  const redirectUrl="http://127.0.0.1:4242/callback";
  const scopes=["study","project.save","schedule.read","schedule.draft"];
  const register=(redirectUri:string)=>app.inject({method:"POST",url:base+"/clients",headers,
    payload:{label:"SDK",redirectUri,scopes}});
  assert.equal((await register("https://allowed.test@other.test/callback")).statusCode,400);
  const created=await register(redirectUrl);
  assert.equal(created.statusCode,200,created.body);
  const clientId=created.json().clientId;
  const state=randomUUID();
  let authorize!:URL, verifier!:string, tokens:OAuthTokens|undefined;
  const provider:OAuthClientProvider={
    redirectUrl,clientMetadata:{redirect_uris:[redirectUrl],scope:scopes.join(" "),token_endpoint_auth_method:"none"},
    state:()=>state,clientInformation:()=>({client_id:clientId,issuer:origin}),
    tokens:()=>tokens,saveTokens:t=>{tokens=t;},
    redirectToAuthorization:url=>{authorize=url;},saveCodeVerifier:value=>{verifier=value;},codeVerifier:()=>verifier,
  };
  const transport=()=>new StreamableHTTPClientTransport(new URL(resource),{authProvider:provider});
  const first=transport();
  const client=new Client({name:"oauth-test",version:"1"});
  await assert.rejects(client.connect(first),UnauthorizedError);
  assert.equal(authorize.pathname,"/api"+base+"/authorize");
  assert.equal(authorize.searchParams.get("resource"),resource);
  assert.equal(authorize.searchParams.get("scope"),scopes.join(" "));
  assert.equal(authorize.searchParams.get("code_challenge_method"),"S256");
  const start=(change:Record<string,string>={})=>{
    const url=new URL(authorize);
    Object.entries(change).forEach(([k,v])=>url.searchParams.set(k,v));
    return fetch(url,{redirect:"manual"});
  };
  const invalidRequests: Record<string,string>[] = [{redirect_uri:redirectUrl+"/extra"},{state:""},
    {resource:resource+"/extra"},{code_challenge_method:"plain"},{scope:"study report"},{scope:"project.save"},{client_id:randomUUID()}];
  for(const changed of invalidRequests){
    const bad=await start(changed);
    assert.equal(bad.status,400);
    assert.equal(bad.headers.get("location"),null);
  }
  assert.equal((await fetch(authorize.href+"&scope=feed",{redirect:"manual"})).status,400);
  const open=async()=>{
    const response=await start();
    assert.equal(response.status,303);
    const location=new URL(response.headers.get("location")!);
    assert.equal(location.origin,origin);
    const path=base+"/requests/"+location.searchParams.get("authorize");
    assert.equal((await app.inject({url:path})).statusCode,401);
    assert.equal((await app.inject({url:path,headers:otherHeaders})).statusCode,404);
    const details=await app.inject({url:path,headers});
    assert.deepEqual(details.json().scopes,scopes);
    assert.equal(details.json().redirectUri,redirectUrl);
    const decide=(approve:boolean,confirmWrites?:true,auth=headers)=>app.inject({method:"POST",url:path,headers:auth,payload:{approve,confirmWrites}});
    assert.equal((await decide(true,true,otherHeaders)).statusCode,404);
    assert.equal((await decide(true,true,{...headers,origin:"https://bad.test"})).statusCode,403);
    assert.equal((await decide(true)).statusCode,400);
    return decide;
  };
  const deny=await open();
  assert.equal(new URL((await deny(false)).json().redirect).searchParams.get("error"),"access_denied");
  assert.equal((await deny(true,true)).statusCode,404);
  const approve=async()=>{
    const decide=await open();
    const callback=new URL((await decide(true,true)).json().redirect);
    assert.equal(callback.searchParams.get("state"),state);
    assert.equal(callback.searchParams.get("iss"),origin);
    assert.equal((await decide(true,true)).statusCode,404);
    return callback.searchParams.get("code")!;
  };
  const code=await approve();
  const tokenParams={code,client_id:clientId,grant_type:"authorization_code",redirect_uri:redirectUrl,resource,code_verifier:verifier};
  const submit=(fields:Record<string,string>,path="/token",extra:Record<string,string>={})=>app.inject({
    method:"POST",url:base+path,headers:{"content-type":"application/x-www-form-urlencoded",...extra},
    payload:new URLSearchParams(fields).toString(),
  });
  for (const changed of [{resource:origin},{code_verifier:"X".repeat(64)},{redirect_uri:redirectUrl+"/wrong"},{client_id:randomUUID()}]){
    assert.equal((await submit({...tokenParams,...changed})).statusCode,400);
  }
  assert.equal((await submit(tokenParams,"/token",{origin:"https://other.test"})).statusCode,403);
  assert.equal((await submit({...tokenParams,scope:"report"})).statusCode,400);
  assert.equal((await submit({client_id:clientId},"/token",headers)).statusCode,400);
  await first.finishAuth(code);
  const issued=provider.tokens() as OAuthTokens;
  assert.equal(issued.scope,scopes.join(" "));
  assert.equal(issued.expires_in,3600);
  assert.equal((await submit(tokenParams)).statusCode,400);
  const connected=new Client({name:"oauth-read",version:"1"});
  await connected.connect(transport());
  assert.deepEqual((await connected.listTools()).tools.map(tool=>tool.name),
    ["schedules","schedule","create_schedule","edit_schedule","studies","study","search_content","start_explore","evidence","save_study"]);
  const plans=await connected.callTool({name:"schedules",arguments:{}});
  assert.equal((plans.structuredContent as {total:number}).total,0);
  await connected.close();
  const check=(token:string)=>app.inject({url:"/v1/mcp",method:"POST",headers:{authorization:"Bearer "+token},
    payload:{jsonrpc:"2.0",method:"tools/list",id:1}});
  assert.equal((await check(issued.access_token)).statusCode,200);
  assert.equal((await app.inject({...discovery,headers:{origin:"https://other.test",authorization:"Bearer "+issued.access_token}})).statusCode,403);
  assert.equal((await submit({client_id:clientId,token:issued.access_token},"/revoke")).statusCode,200);
  assert.equal((await check(issued.access_token)).statusCode,401);
  const expired=await approve();
  await db.pool.query("UPDATE personal_mcp_flow SET expires_at=now()");
  assert.equal((await submit({...tokenParams,code:expired})).statusCode,400);
  const fresh=await approve();
  const exchanges=await Promise.all([1,2].map(()=>submit({...tokenParams,code:fresh})));
  assert.deepEqual(exchanges.map(r=>r.statusCode).sort(),[200,400]);
  const newToken=exchanges.find(r=>r.statusCode===200)!.json().access_token;
  assert.equal((await check(newToken)).statusCode,200);
  const keyList = await app.inject({url:"/v1/personal-mcp",headers});
  assert.ok(!keyList.body.includes(newToken));
  assert.ok(keyList.json().keys.some((k:{oauthClientId:string;active:boolean})=>k.oauthClientId===clientId && k.active));
  const pending=await approve();
  const remove=(auth:typeof headers)=>app.inject({url:base+"/clients/"+clientId,method:"DELETE",headers:auth});
  assert.equal((await remove(otherHeaders)).statusCode,404);
  assert.equal((await remove(headers)).statusCode,200);
  assert.equal((await check(newToken)).statusCode,401);
  assert.equal((await submit({...tokenParams,code:pending})).statusCode,400);
});
