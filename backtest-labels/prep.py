import pickle,json,gzip,os,re,sys,datetime as D,collections
S=pickle.load(open('/home/user/w/s.pkl','rb'));B,cal,out,f5=S['B'],S['cal'],S['out'],S['f5']
R='/home/user/d/';ds=lambda ms:(D.datetime(1970,1,1)+D.timedelta(seconds=ms/1000+28800)).strftime('%Y-%m-%d')
index={}
for k in ('cand','risk'):
    p=f'/home/user/d/new/{k}'
    if not os.path.isdir(p): continue
    for f in os.listdir(p):
        c=f.split('_')[0]
        for b in json.load(open(f'{p}/{f}')): f5.setdefault(c,{}).setdefault(ds(b[0]),{})[b[0]]=tuple(b[1:])
# 除權息參考價
E=collections.defaultdict(dict);dd=R+'daily-delisted-official-20261221/off/'
num=lambda s:float(re.sub(r'<[^>]*>|,','',str(s)))
def dt(s):
    m=re.match(r'^(\d{2,3})[年/](\d{1,2})[月/](\d{1,2})',str(s).strip()) or re.match(r'^(\d{2,3})(\d{2})(\d{2})$',str(s).strip())
    return f'{int(m[1])+1911}-{int(m[2]):02d}-{int(m[3]):02d}'
for f in os.listdir(dd):
    if not re.match('twse_(ex|red)_|tpex_(ex_|red)',f): continue
    j=json.load(gzip.open(dd+f));T=(j.get('data') or []) if f[0:4]=='twse' else [r for t in j.get('tables') or [] for r in t.get('data') or []]
    for r in T:
        try:
            d=dt(r[0])
            if d>'2025-12-01' and num(r[3])>0 and num(r[4])>0: E[str(r[1]).strip()][d]=num(r[4])/num(r[3])
        except Exception: pass
print('除權息筆數',sum(map(len,E.values())))
ixc=S['idx'];ix5=f5.get('IX0001',{})
bars=lambda x:[[t,*x[t]] for t in sorted(x)]
for d in ix5: 
    i=cal.index(d) if d in cal else 0
    if i: index[d]={'b':bars(ix5[d]),'y':list(ix5.get(cal[i-1],{0:(0,0,0,ixc.get(cal[i-1],[0]*4)[3])}).items())and ([ix5[cal[i-1]][t][3] for t in sorted(ix5[cal[i-1]])][-1] if cal[i-1] in ix5 else ixc[cal[i-1]][3])}
print('大盤5分天數',len(index))
rows=[];st=collections.Counter()
for x in out:
    c,d=x['code'],x['day'];b5=f5.get(c,{}).get(d)
    if not b5: st[x['kind'],'缺5分']+=1;continue
    bb=bars(b5)
    if ds(bb[0][0])!=d or len(bb)<4: st[x['kind'],'K棒太少']+=1;continue
    i=cal.index(d);yc=B[c][d][3];rc=bb[-1][4];k=rc/yc
    if abs(k-1)<.02:k=1 # 分割調整比例
    f=E[c].get(d,1);y=B[c][x['ref']][3]*k*f
    if not .89<bb[-1][4]/y<1.115: st[x['kind'],'價格對不上']+=1;continue
    # 之後的日線（除權息還原）
    F=1;fw={}
    for n in range(1,6):
        if i+n<len(cal) and cal[i+n] in B[c]:
            F*=E[c].get(cal[i+n],1);z=B[c][cal[i+n]];fw[n]=[z[0]*k/F,z[3]*k/F]
    rows.append(dict(code=c,day=d,kind=x['kind'],y=y,pv=x['vol']/1000,pl=x['g']>=9.5,b=bb,fw=fw,dc=yc*k,g=x['g']));st[x['kind'],'ok']+=1
print(st)
json.dump(dict(rows=rows,index=index),open('/home/user/w/days.json','w'));pickle.dump(dict(E=dict(E),index=index),open('/home/user/w/aux.pkl','wb'))
