import gzip,json,os,re,datetime as D,collections,pickle
R='/home/user/d/';sn=json.load(gzip.open(R+'daily-snapshot-20261221/snap.json.gz'));dd=R+'daily-delisted-official-20261221/'
ds=lambda t:(D.datetime(1970,1,1)+D.timedelta(seconds=t+28800)).strftime('%Y-%m-%d')
mkt={u['code']:u['mkt'] for u in sn['uni']};name={u['code']:u['name'] for u in sn['uni']}
def yb(j):
    if 't' not in j: return {}
    o={}
    for i,t in enumerate(j['t']):
        if t<1756000000: continue
        x=[j[k][i] for k in 'ohlcv']
        if None in x[:4]: continue
        o[ds(t)]=x
    return o
B={c:yb(j) for c,j in sn['px'].items()}
cal=sorted(B['^TWII']); tr=[d for d in sorted(sn['tr']) if '2025-08-25'<=d<='2026-12-21']
print(len(cal),len(tr),set(tr)-set(cal),set(cal)-set(tr))
for c,m in json.load(gzip.open(dd+'cur_codes.json.gz')):
    f=dd+f'yf/{c}.json.gz'
    if os.path.exists(f): B[c]=yb(json.load(gzip.open(f)) or {'t':[]});mkt[c]=m
for f in os.listdir(dd+'fm'):
    c=f[:4]
    r={x[0]:x[1:6] for x in json.load(gzip.open(dd+'fm/'+f)) or [] if x[0]>'2025-08-25' and x[5]>0 and x[4]>0}
    if r and c not in B: B[c]=r;mkt[c]='dead';print('dead',c,max(r))
cal=tr
idx=B.pop('^TWII')
# 某些補班日 Yahoo 全市場缺
cnt=collections.Counter(d for b in B.values() for d in b)
print('days few',[(d,cnt[d]) for d in cal if cnt[d]<1500])
out=[]
for i in range(6,len(cal)):
    day,ref=cal[i],cal[i-1]
    if day<'2025-12-22': continue
    L=[]
    for c,b in B.items():
        if not re.match(r'^[1-9]\d{3}$',c) or ref not in b or day not in b: continue
        pv=[b[cal[k]] for k in range(i-6,i-1) if cal[k] in b]
        if len(pv)<4 or cal[i-2] not in b: continue
        o,h,l,cl,v=b[ref];pc=b[cal[i-2]][3];g=(cl/pc-1)*100
        if cl<10 or v<=0: continue
        a4=sum(x[4] for x in pv[-4:])/4
        L.append(dict(code=c,day=day,ref=ref,g=g,close=cl,high=h,vol=v,val=cl*v,surge=v/a4 if a4 else 0,pg=pc/pv[-2][3]-1))
    ca=sorted([x for x in L if 3<=x['g']<8 and x['close']>=x['high']*.985 and x['vol']>=1e6],key=lambda x:-x['val'])[:25]
    cs={x['code'] for x in ca}
    ri=sorted([x for x in L if 0<x['g']<10.5],key=lambda x:-x['g'])[:20]
    for x in ca:
        if x['surge']>=1.5: out.append({**x,'kind':'cand'})
    for x in ri:
        if x['code'] not in cs: out.append({**x,'kind':'risk'})
        # 頁面：同時在兩邊時算候選
print(len(out),collections.Counter(x['kind'] for x in out),len({x['day'] for x in out}))
# coverage
have=collections.defaultdict(set)
f5=collections.defaultdict(dict)
for d in ['fugle-overnight-5m','fugle-books']:
    for f in os.listdir(R+d):
        m=re.match(r'^(\d{4})_2',f) or re.match(r'^f_(\d{4})_5_',f)
        if not m: continue
        for b in json.load(open(f'{R}{d}/{f}')):
            f5[m[1]].setdefault(ds(b['t']/1000),{})[b['t']]=(b['o'],b['h'],b['l'],b['c'],b['v'])
miss=[x for x in out if x['day'] not in f5[x['code']]]
print('missing',len(miss),collections.Counter(x['kind'] for x in miss))
pickle.dump(dict(B=B,cal=cal,out=out,f5=dict(f5),idx=idx,mkt=mkt,name=name),open('/home/user/w/s.pkl','wb'))
json.dump(sorted({(x['code'],x['day']) for x in miss}),open('/home/user/w/miss.json','w'))
print(len({x['code'] for x in miss}))
