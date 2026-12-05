import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPair,exportJWK,SignJWT} from "jose";
import worker from "../src/worker.js";
const issuer="https://synthetic-example.cloudflareaccess.com",aud="synthetic-audience";
const {publicKey,privateKey}=await generateKeyPair("RS256");
const jwk=await exportJWK(publicKey);Object.assign(jwk,{kid:"test",alg:"RS256",use:"sig"});
globalThis.fetch=async url=>{assert.equal(String(url),issuer+"/cdn-cgi/access/certs");return Response.json({keys:[jwk]})};
const admin="admin@example.com",member="user@example.com";
const allowed=new Set([member]);
const env={ACCESS_ISSUER:issuer,ACCESS_AUD:aud,SUPERADMIN_EMAIL:admin,
 DB:{prepare(sql){return {bind(email){return {first:async()=>allowed.has(email)?{email}:null}},first:async()=>null}}},
 ASSETS:{fetch:async()=>new Response("Protected asset")}};
async function token(email,audience=aud){return new SignJWT({email}).setProtectedHeader({alg:"RS256",kid:"test"}).setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime("2h").sign(privateKey)}
const request=(path,assertion,headers={})=>new Request("https://example.workers.dev"+path,{headers:{...headers,...(assertion?{"cf-access-jwt-assertion":assertion}:{})}});
test("missing or spoofed identity headers cannot access static assets or API",async()=>{for(const path of ["/","/reference/0.json","/api/session","/api/admin"])assert.equal((await worker.fetch(request(path,null,{"cf-access-authenticated-user-email":admin}),env)).status,403)});
test("invalid and wrong audience JWT are denied",async()=>{assert.equal((await worker.fetch(request("/","invalid"),env)).status,403);assert.equal((await worker.fetch(request("/",await token(admin,"wrong")),env)).status,403)});
test("verified administrator and approved user get correct roles",async()=>{for(const [email,isAdmin] of [[admin,true],[member,false]]){const r=await worker.fetch(request("/api/session",await token(email)),env);assert.equal(r.status,200);assert.equal((await r.json()).user.admin,isAdmin)}});
test("verified but unapproved email cannot access portal",async()=>{assert.equal((await worker.fetch(request("/",await token("stranger@example.com")),env)).status,403)});
test("standard user cannot access admin API",async()=>{assert.equal((await worker.fetch(request("/api/admin",await token(member)),env)).status,403)});
test("revocation denies previously issued valid token",async()=>{const t=await token(member);assert.equal((await worker.fetch(request("/",t),env)).status,200);allowed.delete(member);assert.equal((await worker.fetch(request("/",t),env)).status,403);allowed.add(member)});

function post(path,t,body,origin="https://example.workers.dev"){return new Request("https://example.workers.dev"+path,{method:"POST",headers:{"cf-access-jwt-assertion":t,"Origin":origin,"Content-Type":"application/json"},body:JSON.stringify(body)})}
test("approved user may save shared rules and is audited as verified actor",async()=>{
 const writes=[];
 const db={prepare(sql){return {bind(...args){if(sql.startsWith("SELECT email"))return {first:async()=>allowed.has(args[0])?{email:args[0]}:null};return {sql,args}},first:async()=>null}},batch:async statements=>{writes.push(...statements);return [{meta:{changes:1}},{meta:{changes:1}}]}};
 const settings={regions:["Scotland"],overrides:[]};
 const res=await worker.fetch(post("/api/settings",await token(member),{settings,version:0}),{...env,DB:db});
 assert.equal(res.status,200);assert.deepEqual(await res.json(),{settings,version:1});assert.equal(writes.length,2);assert.equal(writes[1].args[0],member);assert.equal(writes[1].args[1],"settings updated");
});
test("approved user cannot approve or revoke users, or submit cross-origin settings",async()=>{
 const t=await token(member);for(const action of ["approve","revoke"])assert.equal((await worker.fetch(post("/api/users",t,{action,email:"other@example.com"}),env)).status,403);
 assert.equal((await worker.fetch(post("/api/settings",t,{settings:{regions:[],overrides:[]},version:0},"https://other.invalid"),env)).status,403);
});
test("unknown and revoked users cannot change settings",async()=>{
 const settings={regions:[],overrides:[]};assert.equal((await worker.fetch(post("/api/settings",await token("stranger@example.com"),{settings,version:0}),env)).status,403);
 const t=await token(member);allowed.delete(member);try{assert.equal((await worker.fetch(post("/api/settings",t,{settings,version:0}),env)).status,403)}finally{allowed.add(member)}
});
test("approved rule edits preserve validation and optimistic concurrency",async()=>{
 const t=await token(member);assert.equal((await worker.fetch(post("/api/settings",t,{settings:{regions:["Invalid"],overrides:[]},version:0}),env)).status,400);
 const db={prepare(sql){return {bind(...args){if(sql.startsWith("SELECT email"))return {first:async()=>({email:args[0]})};return {sql,args}}}},batch:async()=>[{meta:{changes:0}},{meta:{changes:0}}]};
 assert.equal((await worker.fetch(post("/api/settings",t,{settings:{regions:["Scotland"],overrides:[]},version:1}),{...env,DB:db})).status,409);
});
