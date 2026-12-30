import sys; sys.path[:0]=['/home/user/stock-war-room/bigplayer','/home/user/stock-war-room/fourone']
from types import SimpleNamespace as NS
import numpy as np, core, track
from lab import *
y0,y1=sys.argv[1:3]; RAW=np.load(f'{W}/panel.npz')['R']; cal_=[str(x)[:10] for x in cal]; Q=ix(y0,y1); TR=np.asarray(np.load(f'{W}/panel.npz')['tr'],float)
codes=[str(x) for x in D.codes]; CC=np.load(f'{W}/panel.npz')['C']
ref={b:lists(Q,dict(fam=f,n=10,gate=1,buf=1,liq=2e7,cap=3)) for b,f in track.BOOK.items()}
sm={b:sim(Q,dict(fam=f,n=10,gate=1,buf=1,liq=2e7,cap=3),L=ref[b]) for b,f in track.BOOK.items()}
SC={b:score(dict(fam=f)) for b,f in track.BOOK.items()}
st={'cohorts':[]}
def P_(e,lo,js):
    c=[codes[j] for j in js]; s=slice(lo,e+1); G=np.full((e+1-lo,len(js)),.0); G[D.up[s][:,js]]=.1
    return NS(C=CC[s][:,js],O=D.O[s][:,js],RO=D.O[s][:,js],RAW=RAW[s][:,js],G=G,at={x:i for i,x in enumerate(c)},codes=c)
def step(e):
    lo=max(0,d0[Q[max(0,len(st['cohorts'])-3)]]-60); js=sorted({codes.index(x['code']) for c in st['cohorts'][-3:] for b in track.BOOK for x in c['list'][b]}); k=cal_[lo:e+1]; track.settle(st,P_(e,lo,js),{x:TR[lo+i] for i,x in enumerate(k)},k)
for q in Q:
    d=d0[q]; c=dict(month=cal_[d][:7],D0=cal_[d],gate=bool(G200[d]),index=1,ma200=1,list={})
    for b in track.BOOK:
        A=SC[b][q]; ok=P[q]&np.isfinite(A); last=st['cohorts'][-1] if st['cohorts'] else {}; prev=[codes.index(x) for x in last.get('pos',{}).get(b,[])]
        _,rk=core.choose(A,ok,prev,IND,np.ones(S,bool)); od=[int(j) for j in np.argsort(rk) if ok[j]][:60]; plan,_=core.choose(A,ok,prev,IND,np.ones(S,bool)); c['list'][b]=[dict(code=codes[j],name=codes[j],ind=str(IND[j]),rank=int(rk[j])+1,plan=j in plan) for j in od]
    st['cohorts'].append(c); step(d); step(min(d+1,len(cal_)-1)); step(min(d+8,len(cal_)-1))
step(len(cal_)-1 if y1>='2026-12' else d0[Q[-1]]+15)
for b in track.BOOK:
    bad=[c['D0'] for c,l in zip(st['cohorts'],ref[b]) if sorted(c['pos'][b])!=sorted(codes[int(j)] for j in l)]; a,nav,_=sm[b]; pr=[(x[0],x[1]) for c in st['cohorts'] for x in c['book'][b]['nav']]; r=np.array([v/nav[cal_.index(t)-a] for t,v in pr if cal_.index(t)-a<len(nav)])
    ds=[t for t,_ in pr]; print(b,y0,y1,'月數',len(Q),'買進月',sum(c['gate'] for c in st['cohorts']),'持股不同',bad[:5],len(bad),'淨值比 最小/最大/最後',r.min().round(4),r.max().round(4),r[-1].round(4),'末值',pr[-1],'重複日',len(ds)-len(set(ds)),'缺日',cal_.index(ds[-1])-cal_.index(ds[0])+1-len(ds))
