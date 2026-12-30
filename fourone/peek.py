"""查看用：用最新收盤算四合一名次。不寫 state.json，不影響記帳。輸出 查看.json"""
import json,sys,time
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
import numpy as np,base,core,track
from track import rd,wr,back,TW
now=datetime.now(TW); tr=base.index_tr(now.strftime('%Y-%m-%d'),18); cal=sorted(tr); names,mk,ind=rd('names.json'),rd('market.json'),rd('industry.json')
y,m=map(int,sys.argv[1].split('-')); ms=[back(y,m,k) for k in range(37,-1,-1)]
T=[{c:v for q in('sii','otc') for c,v in rd(f'rev/{q}-{u[0]-1911}-{u[1]}.json').items()} for u in ms]; todo=sorted(T[-1])
def one(c):
    try: r=base.yahoo(f'{c}.{mk[c]}'); return c,base.bars(r) if r else {}
    except Exception as e: print('抓不到',c,str(e)[:60]); return c,{}
with ThreadPoolExecutor(6) as ex: got={c:b for c,b in ex.map(one,todo) if b}
n={d:np.mean([d in got[c] for c in got]) for d in cal[-3:]}; print('股價',len(got),len(todo),'各日到齊',n)
D0=max(d for d in cal[-3:] if n[d]>=.9); k=cal.index(D0); P=base.Px(cal,got); codes=P.codes
f=lambda i:np.array([[(t.get(c) or [None]*3)[i] if (t.get(c) or [None]*3)[i] is not None else np.nan for c in codes] for t in T],float); cur,ly=f(0),f(1); no=np.isnan(cur)|np.isnan(ly); cur[no]=ly[no]=np.nan
X,ok,v=core.price(P.C[:k+1],P.V[:k+1],P.RAW[:k+1]); X.update(core.revenue(cur,ly,[f'{a}-{b:02d}' for a,b in ms])); pe=None
for d in cal[k::-1][:4]:
    try: pe=track.pe_table(d)
    except SystemExit as e: print(e); continue
    ped=d; break
pa=np.array([pe.get(c,[np.nan]*3) for c in codes],float); X.update(core.value(pa)); s,A=core.score(X,ok,'RVLM'); al=[ind.get(c,'?'+c) for c in codes]
new,rk=core.choose(s,ok,[],al,np.ones(len(ok),bool)); od=[int(j) for j in np.argsort(rk) if ok[j] and np.isfinite(s[j])]; g=cur[-1]/ly[-1]-1
o=dict(D0=D0,pe=ped,rev=sys.argv[1],pool=len(od),index=tr[D0],ma200=float(np.mean([tr[d] for d in cal[k-199:k+1]])),made=now.strftime('%Y-%m-%d %H:%M'),miss={q:round(float(np.isnan(np.asarray(X[q],float)[ok]).mean()),3) for q in X},rows=[dict(rank=i+1,code=codes[j],name=names.get(codes[j]),ind=al[j],close=float(P.RAW[k,j]),score=round(float(s[j]),4),pick=j in new,**{q:round(float(A[q][j])*100) if np.isfinite(A[q][j]) else None for q in 'RVLM'},yoy=round(float(g[j]),3) if np.isfinite(g[j]) else None,pe_=[None if np.isnan(z) else z for z in pa[j]],mom=round(float(X['mom12'][j]),3) if np.isfinite(X['mom12'][j]) else None) for i,j in enumerate(od)])
wr('查看.json',o); print({q:o[q] for q in o if q!='rows'}); [print(r) for r in o['rows'][:22]]; [print(r) for r in o['rows'] if r['code'] in('2603','2221')]
