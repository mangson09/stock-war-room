"""籌碼因子：外資持股變化、投信買超、融資變化。輸出 chips.npz"""
import os,json,glob,gzip,sys
import numpy as np
W='/home/user/work'; z=np.load(f'{W}/panel.npz'); codes=list(z['codes']); pos={c:i for i,c in enumerate(codes)}; cal=[str(x) for x in z['cal']]; RAW=z['R']; F=np.load(f'{W}/feats.npz'); d0=[str(x) for x in F['d0']]; V20=F['V20']; S=len(codes)
ci={c:i for i,c in enumerate(cal)}; RF=RAW.copy()
for i in range(1,len(RF)): RF[i]=np.where(np.isnan(RF[i]),RF[i-1],RF[i])
def num(s):
    try: return float(str(s).replace(',','').replace('%',''))
    except ValueError: return np.nan
rd=lambda f:json.load(gzip.open(f))
def tabs(j): return [(j.get('fields') or [],j.get('data') or [])]+[(t.get('fields') or [],t.get('data') or []) for t in j.get('tables',[]) or []]
def snap(mk,kind,d):
    f=f'{W}/chips/out/{mk}-{kind}_{d}.json.gz'; o={}
    if not os.path.exists(f): return None
    for fl,data in tabs(rd(f)):
        if len(data)<20: continue
        fl=[str(x).replace(' ','') for x in fl]
        if kind=='qfii': ic=1 if mk=='tpex' else 0; iv=next(i for i,x in enumerate(fl) if '持股比' in x and '尚可' not in x); ish=next(i for i,x in enumerate(fl) if '發行股數' in x); g=lambda r:(num(r[iv]),num(r[ish]))
        elif mk=='twse': ic=0; g=lambda r:(num(r[6]),num(r[7]))
        else: ic=0; iv=fl.index('資餘額(張)') if '資餘額(張)' in fl else fl.index('資餘額'); il=fl.index('資限額'); g=lambda r:(num(r[iv]),num(r[il]))
        for r in data: o[str(r[ic]).strip()]=g(r)
    return o
def mat(kind):
    A=np.full((len(d0),S,2),np.nan)
    for q,d in enumerate(d0):
        for mk in('twse','tpex'):
            for c,v in (snap(mk,kind,d) or {}).items():
                if c in pos: A[q,pos[c]]=v
    return A
qf=mat('qfii'); mg=mat('margin'); print('外資覆蓋',np.isfinite(qf[:,:,0]).sum(1)[::30],'融資',np.isfinite(mg[:,:,0]).sum(1)[::30])
wk=[]  # (週末日期, 投信淨買股數, 外資)
import re
for mk in('twse','tpex'):
    for f in sorted(glob.glob(f'{W}/chips/out/{mk}-week_*.json.gz')):
        j=rd(f)
        for fl,data in tabs(j):
            if len(data)<20: continue
            fl=[str(x).replace(' ','') for x in fl]; m=re.findall(r'(\d+)年(\d+)月(\d+)日',json.dumps([j.get('title'),[t.get('subtitle') or '' for t in j.get('tables',[]) or []],[t.get('title') or '' for t in j.get('tables',[]) or []]],ensure_ascii=False)); y,mo,dd=map(int,m[-1]); end=f'{y+1911}-{mo:02d}-{dd:02d}'
            if '投信買賣超股數' in fl: it=fl.index('投信買賣超股數')
            elif '投信淨買股數' in fl: it=fl.index('投信淨買股數')
            elif len(fl)>=24: it=13
            else: print('欄位不明',f,fl[:8]); continue
            v=np.full(S,np.nan)
            for r in data:
                c=str(r[0]).strip()
                if c in pos: v[pos[c]]=num(r[it])
            wk.append((mk,end,v))
print('週報',len(wk),{mk:(min([w[1] for w in wk if w[0]==mk],default=0),sum(w[0]==mk for w in wk)) for mk in('twse','tpex')})
X=np.full((len(d0),S,6),np.nan,np.float32)
for q,d in enumerate(d0):
    px=RF[ci[d]]
    for mk in('twse','tpex'):
        L=[w for w in wk if w[0]==mk and w[1]<=d and w[1]>=str(np.datetime64(d)-np.timedelta64(95,'D'))]; L.sort(key=lambda w:w[1])
        if len(L)>=4:
            has=np.isfinite(np.array([w[2] for w in L])).any(0)
            a=np.nansum([w[2] for w in L[-4:]],0)*px/(20*V20[q]+1); b=np.nansum([w[2] for w in L[-12:]],0)*px/(60*V20[q]+1); X[q,has,0]=a[has]; X[q,has,1]=b[has]
    if q>=3: X[q,:,2]=qf[q,:,0]-qf[q-3,:,0]; X[q,:,4]=-(np.log((mg[q,:,0]+50)/(mg[q-3,:,0]+50)))
    X[q,:,3]=qf[q,:,0]; X[q,:,5]=-(mg[q,:,0]/np.where(mg[q,:,1]>0,mg[q,:,1],np.nan))
X[~np.isfinite(X)]=np.nan
np.savez(f'{W}/chips.npz',X=X,names=['trust4','trust12','dfor3','forlvl','dmar3','lowmar'],P=F['P'],nx=F['nx'],d0=F['d0'])
