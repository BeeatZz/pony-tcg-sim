import json,subprocess,time,sys
src,out=sys.argv[1],sys.argv[2]
d=json.load(open(src));seen={};ids=[]
for c in d['cards']:
    if c['copy_key'] not in seen: seen[c['copy_key']]=c['id'];ids.append((c['copy_key'],c['id']))
res={}
try: res=json.load(open(out))
except Exception: pass
H=["-H","X-Inertia: true","-H","X-Inertia-Version: a38cd16d4582b96cea480572efea7b3c","-H","X-Requested-With: XMLHttpRequest","-H","Accept: text/html, application/xhtml+xml"]
for i,(k,cid) in enumerate(ids):
    if k in res: continue
    for attempt in range(3):
        r=subprocess.run(["curl","-s","--max-time","30",f"https://ponyrec.net/cards/{cid}",*H],capture_output=True,text=True)
        try:
            c=json.loads(r.stdout)['props']['card'];res[k]={'effects':c.get('effects',[]),'keywords':[{'name':x['name'],'kind':x.get('kind')} for x in c.get('keywords',[])]};break
        except Exception: time.sleep(3)
    if i%50==0: json.dump(res,open(out,'w'));print(i,len(res),flush=True)
    time.sleep(0.35)
json.dump(res,open(out,'w'));print('done',len(res))
