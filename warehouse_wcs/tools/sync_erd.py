from pathlib import Path
import re
import json
import html

root = Path(__file__).resolve().parents[1] / "docs"
source = (root / "02_DATABASE_ERD.dbml").read_text(encoding="utf8")
design = (root / "02_DATABASE_DESIGN.md").read_text(encoding="utf8")
page = root / "02_DATABASE_ERD.html"
data = page.read_text(encoding="utf8")

domains = ["map", "device", "execution", "traffic", "integration", "history"]
descriptions = dict(re.findall(r"^\| `(\w+)` \| (.*) \|$", design, re.M))
tables, relations = [], []
heights = [0]*7
for match in re.finditer(r"^Table (\w+) \{(.*?)\n\}", source, re.S | re.M):
    name, body = match.groups()
    domain = domains[int(re.findall(r"^// (\d+)\. ", source[:match.start()], re.M)[-1])-1]
    cols = []
    pk = re.search(r"\(([^()]+)\) \[pk\]", body)
    pk_names = pk[1].split(", ") if pk else []
    for field, typ, attrs in re.findall(r"^  (\w+) ([^\s{]+)(.*)$", body, re.M):
        ref = re.search(r"ref: ([>-]) (\w+)\.(\w+)", attrs)
        if ref:
            relations.append({"from":name,"to":ref[2],"label":field+" → "+ref[3]})
        flags = []
        if "[pk" in attrs or field in pk_names:
            flags.append("PK")
        if ref:
            flags.append("FK")
        if "[unique" in attrs:
            flags.append("UQ")
        cols.append(dict(name=field,type=typ,flags=flags))
    choices = {"map":[0,1,2],"device":[3],"execution":[4,5],"traffic":[5],"integration":[6],"history":[6]}
    column = min(choices[domain], key=lambda i: heights[i])
    desc = descriptions[name].replace("`","").replace("**","").replace("\\|","|")
    tables.append(dict(id=name,domain=domain,x=24+column*305,y=24+heights[column],desc=desc,cols=cols))
    heights[column] += len(cols)*20+84

for a, keys, b, targets in re.findall(r"^Ref: (\w+)\.\(([^)]+)\) > (\w+)\.\(([^)]+)\)", source, re.M):
    relations.append({"from":a,"to":b,"label":keys+" → "+targets})
    for col in next(t["cols"] for t in tables if t["id"] == a):
        if col["name"] in keys.split(", ") and "FK" not in col["flags"]:
            col["flags"].append("FK")
assert len(relations) == source.count("ref: ") + source.count("Ref: ")
assert len(tables) == len(descriptions)
def render(records):
    return ",\n      ".join(json.dumps(x, ensure_ascii=False).replace("<","\\u003c") for x in records)
start = data.index("    const TABLES =")
stop = data.index("    document.getElementById('stat-tables')")
data = data[:start]+f"""    const TABLES = [
      {render(tables)}
    ];
    const RELATIONS = [
      {render(relations)}
    ];

"""+data[stop:]
for key in ["all"]+domains:
    count = sum(key in ("all",t["domain"]) for t in tables)
    data = re.sub(r"("+key+r":\s*\{ label: '[^(]+\()\d+",lambda m:m[1]+str(count),data)
data = re.sub(r"\d+ (bảng cốt lõi|Bảng)",lambda m:str(len(tables))+" "+m[1],data)
data = re.sub(r'(id="stat-tables">)\d+',lambda m:m[1]+str(len(tables)),data)
if page.read_text(encoding="utf8") != data:
    page.write_text(data,encoding="utf8",newline="\n")
print(len(tables), "tables,", len(relations),"relations,",sum(len(t["cols"]) for t in tables),"columns")
