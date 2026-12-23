import json,subprocess,time,sys,os
out=sys.argv[1]
H=["-H","X-Inertia: true","-H","X-Requested-With: XMLHttpRequest","-H","Accept: text/html, application/xhtml+xml"]
def get(page,ver):
    r=subprocess.run(["curl","-s","--max-time","30",f"https://ponyrec.net/cards?include_unreleased=1&page={page}","-H",f"X-Inertia-Version: {ver}",*H],capture_output=True,text=True)
    return json.loads(r.stdout)
first=get(1,"a38cd16d4582b96cea480572efea7b3c")
ver=first.get("version");cards=list(first["props"]["cards"]["data"]);last=first["props"]["cards"]["last_page"];sets=first["props"]["sets"]
for p in range(2,last+1):
    time.sleep(0.5);cards+=get(p,ver)["props"]["cards"]["data"]
json.dump({"fetched_from":"https://ponyrec.net/cards","sets":sets,"cards":cards},open(out,"w"))
print(len(cards),last)
