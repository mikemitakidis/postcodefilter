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
