import {normalize,parts,ruleKey,ruleIndex,effectiveRule,validateSettings} from "./filter.mjs";
export const displayCode=(code,type)=>type==="postcode"?code.slice(0,-3)+" "+code.slice(-3):code;
export function regionEntries(lookup,region){
 const entries=[];
 for(const [code,r] of lookup){if(r!==region)continue;const p=parts(code);if(p)entries.push(p)}
 return entries;
}
export function catalogRows(entries,region,settings,level){
 const index=ruleIndex(settings), groups=new Map(), enabled=settings.regions.includes(region);
 for(const p of entries){
  const key=p[level==="postcode"?"full":level];let row=groups.get(key);
  if(!row){row={code:key,total:0,included:0,area:p.area,district:level==="area"?null:p.district};groups.set(key,row)}
  const r=effectiveRule(p,region,index);row.total++;if(r?r.action==="include":enabled)row.included++;
 }
 return [...groups.values()].sort((a,b)=>a.code.localeCompare(b.code,"en",{numeric:true}));
}
export function setRegionRule(settings,region,type,value,action){
 const key=ruleKey(type,value,region);
 const overrides=settings.overrides.filter(r=>ruleKey(r.type,r.value,r.region)!==key);
 if(action!==null)overrides.push({type,value:normalize(value),action,region});
 return validateSettings({...settings,overrides});
}
export function filterCatalog(rows,query,parent){
 const q=normalize(query);return rows.filter(r=>(!q||r.code.startsWith(q))&&(!parent||(parent.type==="area"?r.area===parent.code:r.district===parent.code)));
}
