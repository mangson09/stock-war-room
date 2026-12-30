"""大盤 ETF 擇時（挑選期）"""
import numpy as np, lab
from lab import *
def tim(kind,a,b):
    r=np.r_[0,D.tr[1:]/D.tr[:-1]-1]; w=np.ones(ND)
    vol=np.array([r[max(0,i-59):i+1].std()*245**.5 if i>60 else .2 for i in range(ND)])
    if 'ma' in kind: w*=G200
    if 'v10' in kind: w=w*np.minimum(1,.10/vol)
    if 'v15' in kind: w=w*np.minimum(1,.15/vol)
    if 'half' in kind: w=np.where(G200,1.,.5)
    h=np.zeros(ND); cur=0.
    for i in range(1,ND):
        if WE[i-1] and abs(w[i-1]-cur)>.1 or i==1: cur=w[i-1]     # 每週最後一天看、隔天換
        h[i]=cur
    h=np.r_[0,h[:-1]]                                             # 隔天收盤才換到，保守
    x=h*r-np.abs(np.diff(h,prepend=0))*.003; return x[a:b]
if __name__=='__main__':
    q=ix(*FIND); a,b=d0[q[0]],d0[q[-1]+1]+1
    for k in('hold','ma','v10','v15','ma+v10','ma+v15','half'):
        x=tim(k,a+1,b); n=np.r_[1,np.cumprod(1+x)]; print(k,'年',round((n[-1]**(245/len(x))-1)*100,1),'回落',round(mdd(n)*100,1),'夏普',round(x.mean()/x.std()*245**.5,2),'壓10%',[round(100*v,1) for v in atdd(x)])
