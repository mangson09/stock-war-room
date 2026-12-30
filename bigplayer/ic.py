"""單一因子：只看挑選期"""
import os,sys,numpy as np
from scipy.stats import rankdata
W=os.environ.get('RSW','/home/user/work'); F=np.load(f'{W}/{sys.argv[1] if len(sys.argv)>1 else "feats.npz"}'); X,P,nx,d0=F['X'],F['P'],F['nx'],F['d0']; END=np.searchsorted(d0,'2018-12'); 
print('月數',END,d0[0],d0[END-1])
for k,n in enumerate(F['names']):
    ic=[];top=[];bot=[];un=[]
    for q in range(END):
        ok=P[q]&~np.isnan(nx[q])&~np.isnan(X[q,:,k])
        if ok.sum()<100: continue
        x=rankdata(X[q,ok,k]);y=nx[q,ok]; ic.append(np.corrcoef(x,rankdata(y))[0,1]); m=nx[q,P[q]&~np.isnan(nx[q])].mean(); s=len(x); top.append(y[x>s*.9].mean()-m); bot.append(y[x<=s*.1].mean()-m)
    if len(ic)<24: continue
    ic,top,bot=map(np.array,(ic,top,bot)); t=lambda a:a.mean()/a.std()*len(a)**.5
    print(f'{n:9s} n={len(ic):3d} IC {ic.mean():+.3f} t{t(ic):+5.1f} | 前10%超額/月 {top.mean()*100:+.2f}% t{t(top):+5.1f} | 後10% {bot.mean()*100:+.2f}% t{t(bot):+5.1f}')
