// QA-only synthetic browser harness. Never deploy this local mock server.
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import {chromium} from "playwright";
import ExcelJS from "exceljs";
import {DEFAULT_SETTINGS,classify} from "../src/filter.mjs";
const root=path.resolve(".cloudflare/output/v1/workers/default/assets");
const manifest=JSON.parse(await fs.readFile(path.join(root,"reference/manifest.json"),"utf8"));
assert.equal(manifest.coverage,"GB");
assert.equal(manifest.shards,16);
const lookup=new Map();
for(let i=0;i<manifest.shards;i++)for(const [k,v] of Object.entries(JSON.parse(await fs.readFile(path.join(root,"reference",i+".json"),"utf8"))))lookup.set(k,v);
assert.equal(lookup.size,manifest.count);
assert(![...lookup.keys()].some(k=>k.startsWith("BT")));
const validME=[...lookup].find(([k,v])=>/^ME\d/.test(k)&&v==="South East England")?.[0];assert(validME,"Active ME postcode required");
const samples=[
 ["M1 3WB","included","North West England"],
 [validME,"excluded","South East England"],
 ["ME15 6RS","review","Unknown"],
 ["EH1 2NG","included","Scotland"],
 ["SW1A 1AA","excluded","London"],
 ["BT1 5GS","included","Northern Ireland"],
 ["not a postcode","review","Unknown"]
];
for(const [pc,status,region] of samples){const actual=classify(pc,lookup,DEFAULT_SETTINGS);assert.deepEqual([actual.status,actual.region],[status,region],pc);console.log(pc,actual.status,actual.region);}
for(const region of DEFAULT_SETTINGS.regions.filter(r=>r!=="Northern Ireland")) {
 const pc=[...lookup].find(([k,v])=>v===region)?.[0];assert(pc,region);assert.equal(classify(pc,lookup,DEFAULT_SETTINGS).status,"included",pc);
}
const session={user:{email:"qa@example.invalid",admin:true},settings:DEFAULT_SETTINGS,version:0};
const mime={".html":"text/html",".css":"text/css",".js":"application/javascript",".json":"application/json"};
const security="default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const server=http.createServer(async(req,res)=>{
 try{
 const url=new URL(req.url,"http://127.0.0.1");const p=url.pathname;
 if(p==="/api/settings"&&req.method==="POST"){let body="";for await(const chunk of req)body+=chunk;const data=JSON.parse(body);assert.equal(data.version,session.version);session.settings=data.settings;session.version++;res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({settings:session.settings,version:session.version}));return}
 if(p==="/api/session"){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify(session));return}
 if(p==="/api/admin"){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({users:[],audit:[]}));return}
 if(p.startsWith("/api/")){res.writeHead(404);res.end();return}
 const file=path.resolve(root,"."+(p==="/"||p==="/results"?"/index.html":p));
 if(!file.startsWith(root+path.sep))throw Error("path");
 const bytes=await fs.readFile(file);res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream","Content-Security-Policy":security,"Cache-Control":"no-store"});res.end(bytes);
 }catch{res.writeHead(404);res.end()}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({headless:true});const context=await browser.newContext({acceptDownloads:true});const page=await context.newPage();
const errors=[];context.on("page",p=>p.on("pageerror",e=>errors.push(String(e))));page.on("pageerror",e=>errors.push(String(e)));
try{
 await page.goto(origin);
 await page.getByRole("heading",{name:"Filter bookings",exact:true}).waitFor();
 const csv="Postal Code,Name,Phone,Address\n,Manchester,07123456789,M1 3WB\n"+validME+",Kent,07000000000,\nBT1 5GS,Belfast,07000000001,BT1 5GS\ninvalid,Review row,07000000002,\nM1 3WB,Conflict row,07000000003,SW1A 1AA\n";
 const [tab]=await Promise.all([page.waitForEvent("popup"),page.locator("input[type=file]").setInputFiles({name:"synthetic.csv",mimeType:"text/csv",buffer:Buffer.from(csv)})]);
 await tab.getByRole("heading",{name:"Filtered bookings"}).waitFor({timeout:90000});
 assert.equal(await tab.locator("tbody tr").count(),2);
 assert(await tab.getByText("07123456789",{exact:true}).isVisible());assert(await tab.locator("tbody").getByRole("cell",{name:"Address",exact:true}).isVisible());assert(await tab.getByRole("cell",{name:"Both",exact:true}).isVisible());
 assert(await tab.getByText("BT postcode area (existence not verified)",{exact:true}).isVisible());
 await tab.getByLabel("Status").selectOption("excluded");assert(await tab.getByText("Kent",{exact:true}).isVisible());assert.equal(await tab.locator("tbody tr").count(),1);
 await tab.getByLabel("Status").selectOption("review");assert(await tab.getByText("Review row",{exact:true}).isVisible());assert(await tab.getByRole("cell",{name:"Conflict",exact:true}).isVisible());assert.equal(await tab.locator("tbody tr").count(),2);
 await tab.getByLabel("Status").selectOption("included");await tab.getByLabel("Search").fill("Manchester");assert.equal(await tab.locator("tbody tr").count(),1);
 const [download]=await Promise.all([tab.waitForEvent("download"),tab.getByRole("button",{name:"CSV",exact:true}).click()]);assert.equal(download.suggestedFilename(),"Filtered_Bookings.csv");
 await tab.close();
 const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet("Bookings");sheet.addRow(["Postal Code","Phone","ID","Address Line 1"]);sheet.addRow(["invalid","07123456789",7,"Edinburgh EH1 2NG"]);sheet.getCell("C2").numFmt="0000";
 const [excelTab]=await Promise.all([page.waitForEvent("popup"),page.locator("input[type=file]").setInputFiles({name:"synthetic.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:Buffer.from(await workbook.xlsx.writeBuffer())})]);
 await excelTab.getByRole("heading",{name:"Filtered bookings"}).waitFor({timeout:90000});
 assert(await excelTab.getByText("0007",{exact:true}).isVisible());assert(await excelTab.getByText("07123456789",{exact:true}).isVisible());assert(await excelTab.getByRole("cell",{name:"Scotland",exact:true}).isVisible());assert(await excelTab.locator("tbody").getByRole("cell",{name:"Address",exact:true}).isVisible());assert(await excelTab.getByRole("cell",{name:"EH1 2NG",exact:true}).isVisible());console.log("PASS postcode source and conflicts in real browser CSV/XLSX upload");

 await page.getByRole("button",{name:"Postcodes",exact:true}).click();
 await page.getByRole("button",{name:"View North West England postcodes",exact:true}).click();
 const panel=page.getByLabel("North West England postcode browser",{exact:true});
 await panel.getByLabel("Postcode detail level").waitFor({timeout:90000});
 const m=panel.getByRole("row").filter({has:page.getByRole("button",{name:"M ›",exact:true})});
 await m.getByRole("button",{name:"M ›",exact:true}).click();
 await panel.getByLabel("Search postcode list").fill("M1");
 const m1=panel.getByRole("row").filter({has:page.getByRole("button",{name:"M1 ›",exact:true})});
 await m1.getByRole("button",{name:"M1 ›",exact:true}).click();
 await panel.getByLabel("Search postcode list").fill("M1 3WB");
 const full=panel.getByRole("row").filter({has:page.getByRole("cell",{name:"M1 3WB",exact:true})});
 await full.getByRole("button",{name:"Exclude",exact:true}).click();
 assert(await full.getByText("Excluded",{exact:true}).isVisible());
 await page.getByRole("button",{name:"Save changes",exact:true}).click();
 await page.getByText("Changes saved.",{exact:true}).waitFor();
 assert.deepEqual(session.settings.overrides,[{type:"postcode",value:"M13WB",action:"exclude",region:"North West England"}]);
 await page.reload();
 await page.getByRole("button",{name:"Postcodes",exact:true}).click();
 await page.getByRole("button",{name:"View North West England postcodes",exact:true}).click();
 await panel.getByLabel("Postcode detail level").selectOption("postcode");
 await panel.getByLabel("Search postcode list").fill("M1 3WB");
 await full.getByRole("button",{name:"Include",exact:true}).click();
 assert(await full.getByText("Included",{exact:true}).isVisible());
 await page.getByRole("button",{name:"Save changes",exact:true}).click();
 await page.getByText("Changes saved.",{exact:true}).waitFor();
 assert.equal(session.settings.overrides[0].action,"include");
 await full.getByRole("button",{name:"Reset rule",exact:true}).click();
 await page.getByRole("button",{name:"Save changes",exact:true}).click();
 await page.getByText("Changes saved.",{exact:true}).waitFor();
 assert.deepEqual(session.settings.overrides,[]);
 await page.getByRole("button",{name:"View Northern Ireland postcodes",exact:true}).click();
 await page.getByText("Northern Ireland is matched using the BT area rule.",{exact:false}).waitFor();
 console.log("PASS regional browser: area/district/full drilldown, exclude, save, reload, edit, reset, BT notice");
 assert.deepEqual(errors,[]);
 console.log("PASS: actual postcode reference, all seven regions, CSV/XLSX upload, new results tab, search, status filters, export and leading zeroes");
}finally{await browser.close();await new Promise(r=>server.close(r))}
