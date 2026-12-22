"""隨機選股測試：兩套引擎要一致"""
import lib,numpy as np
from lib import *
from audit_engine import slow
S=lib.load()
g=np.random.default_rng(1);tc=np.cumsum(S['VAL'],0)
for a,b in(('2005-12-30','2014-12-31'),('2014-12-31','2026-12-21')):
    i0,i1=CI[a],CI[b]
    for rep in range(3):
        P={}
        for i in range(i0,i1-1,61):
            ok=np.where(S['TRD'][i]&((tc[i]-tc[i-20])/20>(2e7 if rep else 2e6)))[0]
            if rep==2: ok=np.r_[ok[S['dead'][ok]],ok[:5]]
            P[i]=list(g.permutation(ok)[:60])
        n,_=lib.simulate(S,P,i0,i1,20);m=slow(S,P,i0,i1,20);print(a,rep,n[-1],m[-1],np.abs(n/m-1).max())
