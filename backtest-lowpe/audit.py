"""用另一套逐日寫法重算，核對 lib.simulate"""
import lib,numpy as np
from lib import *
S=lib.load();F,O,T,G,last,rec=[S[k] for k in('F','OPEN','TRD','GAP','last','rec')]
def slow(P,i0,i1,N,k=1.,slip=.001):
    cb=.001425*k+slip*k;cs=.004425*k+slip*k;cash=1.;u={};pend=set();nav=[1.]
    for t in range(i0+1,i1+1):
        lim=.095 if t>=LIM else .065
        px=lambda j:O[t,j] if T[t,j] else F[t,j]
        if t-1 in P:
            tot=cash+sum(u[j]*px(j) for j in u);tg=tot/N;sel=[]
            for j in P[t-1]:
                if len(sel)==N:break
                if T[t,j] and (j in u or G[t,j]<lim):sel.append(j)
            pend=set()
            for j in list(u):
                if j not in sel:
                    if T[t,j] and G[t,j]>-lim:cash+=u.pop(j)*O[t,j]*(1-cs)
                    else:pend.add(j)
                else:
                    v=u[j]*px(j)
                    if v>tg and G[t,j]>-lim:cash+=(v-tg)*(1-cs);u[j]=tg/O[t,j]
            need={j:tg-u.get(j,0)*px(j) for j in sel};need={j:v for j,v in need.items() if v>1e-12 and G[t,j]<lim}
            q=sum(need.values())*(1+cb);g=min(1,cash/q) if q else 0
            for j,v in need.items():cash-=v*g*(1+cb);u[j]=u.get(j,0)+v*g/O[t,j]
        else:
            for j in list(pend):
                if T[t,j] and G[t,j]>-lim:cash+=u.pop(j)*O[t,j]*(1-cs);pend.discard(j)
        for j in list(u):
            if last[j]<ND-30 and t>=last[j]+20:cash+=u.pop(j)*F[t,j]*rec[j];pend.discard(j)
        nav.append(cash+sum(u[j]*F[t,j] for j in u))
    return np.array(nav)
g=np.random.default_rng(1);tc=np.cumsum(S['VAL'],0)
for a,b in(('2005-12-30','2014-12-31'),('2014-12-31','2026-12-21')):
    i0,i1=CI[a],CI[b]
    for rep in range(3):
        P={}
        for i in range(i0,i1-1,61):
            ok=np.where(S['TRD'][i]&((tc[i]-tc[i-20])/20>(2e7 if rep else 2e6)))[0]
            if rep==2: ok=np.r_[ok[S['dead'][ok]],ok[:5]]
            P[i]=list(g.permutation(ok)[:60])
        n,_=lib.simulate(S,P,i0,i1,20);m=slow(P,i0,i1,20);print(a,rep,n[-1],m[-1],np.abs(n/m-1).max())
