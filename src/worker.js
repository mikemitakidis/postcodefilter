import {createRemoteJWKSet,jwtVerify} from "jose";
import {DEFAULT_SETTINGS,validateSettings} from "./filter.mjs";
const security={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const json=(o,status=200)=>Response.json(o,{status,headers:security});
const emailRegex=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let keySet,keyIssuer;
async function identify(req,env){
 const issuer=env.ACCESS_ISSUER?.replace(/\/$/,""),audience=env.ACCESS_AUD,admin=env.SUPERADMIN_EMAIL?.trim().toLowerCase();
 if(!issuer||!audience||!admin||!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/i.test(issuer))return null;
 const token=req.headers.get("cf-access-jwt-assertion");if(!token)return null;
 try{
 if(keyIssuer!==issuer){keySet=createRemoteJWKSet(new URL(issuer+"/cdn-cgi/access/certs"));keyIssuer=issuer}
 const {payload}=await jwtVerify(token,keySet,{issuer,audience,algorithms:["RS256"],requiredClaims:["exp","iat","email"]});
 const email=typeof payload.email==="string"?payload.email.trim().toLowerCase():"";
 if(!emailRegex.test(email))return null;
 if(email===admin)return {email,admin:true};
 const approved=await env.DB.prepare("SELECT email FROM approved_users WHERE email=?").bind(email).first();
 return approved?{email,admin:false}:null;
 }catch{return null}
}
async function getSettings(db){const row=await db.prepare("SELECT value,version FROM settings WHERE id=1").first();return row?{settings:validateSettings(JSON.parse(row.value)),version:row.version}:{settings:DEFAULT_SETTINGS,version:0}}
export default {async fetch(req,env){
 const user=await identify(req,env);if(!user)return json({error:"Access denied. Contact the administrator."},403);
 const url=new URL(req.url);
 try{
 if(!url.pathname.startsWith("/api/")){
 if(!["GET","HEAD"].includes(req.method))return json({error:"Method not allowed"},405);
 const res=await env.ASSETS.fetch(req);const headers=new Headers(res.headers);for(const [k,v] of Object.entries(security))headers.set(k,v);
 return new Response(res.body,{status:res.status,headers});
 }
 if(req.method==="GET"&&url.pathname==="/api/session")return json({user,...await getSettings(env.DB)});
 if(!user.admin&&url.pathname!=="/api/settings")return json({error:"Administrator only"},403);
 if(req.method==="GET"&&url.pathname==="/api/admin"){
 const [users,audit]=await Promise.all([env.DB.prepare("SELECT email,added_at FROM approved_users ORDER BY email").all(),env.DB.prepare("SELECT actor,action,detail,created_at FROM audit ORDER BY id DESC LIMIT 100").all()]);
 return json({users:users.results,audit:audit.results});
 }
 if(req.method!=="POST")return json({error:"Not found"},404);
 if(req.headers.get("Origin")!==url.origin||!req.headers.get("Content-Type")?.startsWith("application/json"))return json({error:"Invalid request"},403);
 const raw=await req.text();if(raw.length>100000)return json({error:"Request too large"},413);
 let body;try{body=JSON.parse(raw)}catch{return json({error:"Invalid JSON"},400)}
 if(url.pathname==="/api/settings"){
 let value;try{value=validateSettings(body.settings)}catch{return json({error:"Invalid or duplicate postcode rules"},400)}
 if(!Number.isInteger(body.version)||body.version<0)return json({error:"Invalid version"},400);
 const update=body.version===0?env.DB.prepare("INSERT INTO settings(id,value,version) VALUES(1,?,1) ON CONFLICT(id) DO NOTHING").bind(JSON.stringify(value)):env.DB.prepare("UPDATE settings SET value=?,version=version+1 WHERE id=1 AND version=?").bind(JSON.stringify(value),body.version);
 const audit=env.DB.prepare("INSERT INTO audit(actor,action,detail) SELECT ?,?,? WHERE changes()=1").bind(user.email,"settings updated",JSON.stringify(value));
 const result=await env.DB.batch([update,audit]);if(result[0].meta.changes!==1)return json({error:"Settings changed. Reload and retry."},409);
 return json({settings:value,version:body.version+1});
 }
 if(url.pathname==="/api/users"){
 const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
 if(email.length>254||!emailRegex.test(email)||email===user.email||!["approve","revoke"].includes(body.action))return json({error:"Invalid email or action"},400);
 const write=body.action==="approve"?env.DB.prepare("INSERT OR IGNORE INTO approved_users(email) VALUES(?)").bind(email):env.DB.prepare("DELETE FROM approved_users WHERE email=?").bind(email);
 await env.DB.batch([write,env.DB.prepare("INSERT INTO audit(actor,action,detail) SELECT ?,?,? WHERE changes()=1").bind(user.email,body.action,email)]);
 return json({ok:true});
 }
 return json({error:"Not found"},404);
 }catch{return json({error:"Service unavailable. Contact the administrator."},503)}
}};
