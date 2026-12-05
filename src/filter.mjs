export const REGIONS=["North East England","North West England","Yorkshire and the Humber","East Midlands","West Midlands","Scotland","Northern Ireland","East of England","London","South East England","South West England","Wales","Other"];
export const DEFAULT_SETTINGS={regions:REGIONS.slice(0,7),overrides:[]};
export const normalize=v=>String(v??"").toUpperCase().replace(/\s+/g,"");
export function parts(value){const full=normalize(value);const m=/^([A-Z]{1,2})([0-9][0-9A-Z]?)([0-9][A-Z]{2})$/.exec(full);return m?{full,area:m[1],district:m[1]+m[2]}:null}
export function validateSettings(s){
 if(!s||!Array.isArray(s.regions)||!Array.isArray(s.overrides)||s.overrides.length>500||s.regions.some(r=>!REGIONS.includes(r)))throw Error("Invalid settings");
 const seen=new Set();const overrides=s.overrides.map(r=>{
 const value=normalize(r.value),region=r.region??null,key=ruleKey(r.type,value,region);
 const valid=r.type==="area"?/^[A-Z]{1,2}$/.test(value):r.type==="district"?/^[A-Z]{1,2}[0-9][0-9A-Z]?$/.test(value):r.type==="postcode"?!!parts(value):false;
 if(!valid||(region!==null&&!REGIONS.includes(region))||!["include","exclude"].includes(r.action)||seen.has(key))throw Error("Invalid or duplicate rule");
 seen.add(key);return {type:r.type,value,action:r.action,...(region?{region}:{})}});
 return {regions:[...new Set(s.regions)],overrides};
}
export const ruleKey=(type,value,region=null)=>JSON.stringify([type,normalize(value),region||null]);
export const ruleIndex=s=>new Map(s.overrides.map(r=>[ruleKey(r.type,r.value,r.region),r]));
export function effectiveRule(p,region,index){for(const type of ["postcode","district","area"]){const v=p[type==="postcode"?"full":type];const r=index.get(ruleKey(type,v,region))||index.get(ruleKey(type,v));if(r)return r}return null}
export function classify(value,lookup,s,index=ruleIndex(s)){
 const p=parts(value);if(!p)return {status:"review",region:"Unknown",reason:"Missing or invalid postcode"};
 const exactRegion=lookup.get(p.full);const btAreaOnly=!exactRegion&&p.area==="BT"&&/^BT[1-9][0-9]?[0-9][A-Z]{2}$/.test(p.full);const region=btAreaOnly?"Northern Ireland":exactRegion;if(!REGIONS.includes(region))return {status:"review",region:"Unknown",reason:"Not in current reference"};
 const r=effectiveRule(p,region,index);if(r)return {status:r.action==="include"?"included":"excluded",region,reason:"Manual "+r.type+" rule"+(btAreaOnly?" (BT area only; existence not verified)":"")};
 return {status:s.regions.includes(region)?"included":"excluded",region,reason:btAreaOnly?"BT postcode area (existence not verified)":"Official region"};
}
export function filterRows(headers,rows,lookup,s){const indices=headers.map((h,i)=>String(h).replace(/^\uFEFF/,"").trim().toLowerCase().replace(/\s+/g," ")==="postal code"?i:-1).filter(i=>i>=0);if(indices.length!==1)throw Error("The file must contain exactly one Postal Code column.");const index=ruleIndex(s);return {headers,records:rows.map(cells=>({cells,...classify(cells[indices[0]],lookup,s,index)}))}}
export const safeCsvCell=v=>/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(String(v??""))?"'"+String(v):String(v??"");
