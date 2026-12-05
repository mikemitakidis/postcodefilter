"""Create protected browser lookup assets from an official ONSPD nationwide CSV.
Review licence and attribution before use. Never commit generated data."""
import csv, json, pathlib, sys, collections, re
if len(sys.argv) not in (3,4) or (len(sys.argv)==4 and sys.argv[3]!="--gb-only"): raise SystemExit("Usage: python scripts/build_postcodes.py nationwide.csv YYYY-MM [--gb-only]")
src,release=sys.argv[1:3]
gb_only=len(sys.argv)==4
regions=dict(zip(["E1200000"+str(i) for i in range(1,10)],["North East England","North West England","Yorkshire and the Humber","East Midlands","West Midlands","East of England","London","South East England","South West England"]))
countries={"S92000003":"Scotland","N92000002":"Northern Ireland","W92000004":"Wales","L93000001":"Other","M83000003":"Other"}
parts=[{} for _ in range(16)]
counts=collections.Counter()
with open(src,encoding="utf-8-sig",newline="") as f:
    reader=csv.DictReader(f)
    names={n.strip().lower():n for n in reader.fieldnames or []}
    for logical in ("ctry","rgn"):
        candidates=[n for n in names if n==logical or re.fullmatch(logical+r"\d{2}cd",n)]
        if len(candidates)!=1: raise SystemExit(f"Expected exactly one {logical} field, found {candidates}; header: {list(names)}")
        names[logical]=names[candidates[0]]
    if not {"pcds","doterm","ctry","rgn"}<=names.keys(): raise SystemExit(f"Expected ONSPD postcode and geography fields; header: {list(names)}")
    print("ONSPD columns:", {k:names[k] for k in ("pcds","doterm","ctry","rgn")},flush=True)
    for row in reader:
        get=lambda n:(row[names[n]] or "").strip()
        if get("doterm"): continue
        pc="".join(get("pcds").upper().split())
        country=get("ctry")
        if gb_only and (country=="N92000002" or pc.startswith("BT")): continue
        region=regions.get(get("rgn")) if country=="E92000001" else countries.get(country)
        if not pc or not region: continue
        bucket=sum(map(ord,pc))%len(parts)
        if pc in parts[bucket] and parts[bucket][pc]!=region: raise SystemExit("Conflicting postcode")
        parts[bucket][pc]=region
        counts[region]+=1
required=set(regions.values())|{"Scotland","Wales"}
if not gb_only: required.add("Northern Ireland")
if gb_only and any(k.startswith("BT") for p in parts for k in p): raise SystemExit("Northern Ireland data excluded from GB reference")
if not required<=counts.keys() or sum(map(len,parts))<1000000: raise SystemExit("Incomplete reference; check input")
out=pathlib.Path("public/reference")
out.mkdir(parents=True,exist_ok=True)
for i,p in enumerate(parts):
    data=json.dumps(p,separators=(",",":"))
    if len(data.encode())>25*1024*1024: raise SystemExit("Shard too large")
    (out/f"{i}.json").write_text(data,encoding="utf-8")
(out/"manifest.json").write_text(json.dumps({"release":release,"coverage":"GB" if gb_only else "UK","shards":len(parts),"count":sum(map(len,parts))}),encoding="utf-8")
print(counts)
