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
// Header names are deliberately allowlisted: never scan arbitrary customer fields.
const headerKey=h=>String(h??"").replace(/^\uFEFF/,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const POSTCODE_HEADERS=new Set(["postalcode","postcode","zip","zipcode","postzip","postcodezip","zippostalcode","postalzipcode","postalcodezip","addresspostcode","addresspostalcode","customerpostcode","customerpostalcode","bookingpostcode","bookingpostalcode","propertypostcode","propertypostalcode"]);
const ADDRESS_HEADERS=new Set(["address","addresses","fulladdress","streetaddress","addressstreet","street","addressline","addresslines","customeraddress","bookingaddress","propertyaddress","serviceaddress","installationaddress","jobaddress","siteaddress","locationaddress","deliveryaddress","homeaddress","residentialaddress"]);
export function detectPostcodeColumns(headers){
 const postal=[],address=[];
 headers.forEach((h,i)=>{
  const key=headerKey(h);
  if(POSTCODE_HEADERS.has(key))postal.push(i);
  else if(ADDRESS_HEADERS.has(key)||/^(?:(?:customer|booking|property|service|installation|job|site|location|delivery|home|residential|street)?address(?:line)?[1-5]|line[1-5]address)$/.test(key))address.push(i);
 });
 if(!postal.length&&!address.length)throw Error("No recognized Postal Code or Address column. Check the file headers.");
 return {postal,address};
}
// Require full UK-style tokens, not arbitrary prefixes or embedded ID fragments.
export function extractPostcodeCandidates(value){
 const text=String(value??"").toUpperCase();
 const found=text.matchAll(/(?<![A-Z0-9])[A-Z]{1,2}[0-9][0-9A-Z]?\s*[0-9][A-Z]{2}(?![A-Z0-9])/g);
 return [...new Set([...found].map(m=>normalize(m[0])))];
}
const formatPostcode=p=>p.slice(0,-3)+" "+p.slice(-3);
function rowCandidates(cells,indices){
 const codes=new Set();
 for(const i of indices)for(const p of extractPostcodeCandidates(cells[i]))codes.add(p);
 return codes;
}
export function resolveBookingPostcode(cells,columns,lookup,s,index=ruleIndex(s)){
 const postal=rowCandidates(cells,columns.postal),address=rowCandidates(cells,columns.address);
 const all=[...new Set([...postal,...address])];
 const valid=all.map(p=>({p,...classify(p,lookup,s,index)})).filter(r=>r.status!=="review");
 const display=all.map(formatPostcode).join(" / ");
 if(valid.length>1)return {status:"review",region:"Unknown",reason:"Conflicting or multiple valid postcodes",matchedPostcode:display,postcodeSource:"Conflict"};
 if(valid.length===1){
  const {p,...result}=valid[0];
  const inPostal=postal.has(p),inAddress=address.has(p);
  return {...result,matchedPostcode:formatPostcode(p),postcodeSource:inPostal&&inAddress?"Both":inPostal?"Postal Code":"Address"};
 }
 return {status:"review",region:"Unknown",reason:all.length?"Postcode not in current reference":"Missing or invalid postcode",matchedPostcode:display,postcodeSource:postal.size&&address.size?"Both":postal.size?"Postal Code":address.size?"Address":"Not found"};
}
export function filterRows(headers,rows,lookup,s){
 const columns=detectPostcodeColumns(headers),index=ruleIndex(s);
 return {headers,records:rows.map(cells=>({cells,...resolveBookingPostcode(cells,columns,lookup,s,index)}))};
}
export const safeCsvCell=v=>/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(String(v??""))?"'"+String(v):String(v??"");
