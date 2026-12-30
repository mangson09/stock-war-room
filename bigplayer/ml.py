"""機器學習：每年重訓一次，只用當時已知的資料，預測下個月相對名次。輸出 ml.npz"""
import numpy as np,lightgbm as lgb,warnings; warnings.simplefilter('ignore')
from lab import *
nx=F['nx']; Z=np.full((len(ks),S,len(NM)),np.nan,np.float32); Y=np.full((len(ks),S),np.nan)
for q in range(len(ks)):
    for k in range(len(NM)): Z[q,:,k]=pct(X[q,:,k],P[q])
    Y[q]=pct(nx[q],P[q])
use=[k for k,n in enumerate(NM) if n!='small']; O=np.full((len(ks),S),np.nan); yr=np.array([cal[d][:4] for d in d0]).astype(int)
for y in range(2009,2027):
    te=np.where(yr==y)[0]; tr=np.arange(0,te[0]-1)                 # 最後一個月的結果還沒出來，不能用
    m=np.isfinite(Y[tr]); A=Z[tr][m][:,use]; b=Y[tr][m]
    g=[lgb.train(dict(objective='l2',learning_rate=.03,num_leaves=15,min_data_in_leaf=800,feature_fraction=.5,bagging_fraction=.7,bagging_freq=1,lambda_l2=10,verbose=-1,num_threads=4,seed=s),lgb.Dataset(A,b),200) for s in range(3)]
    for q in te: j=np.where(P[q])[0]; O[q,j]=np.mean([h.predict(Z[q][j][:,use]) for h in g],0)
np.savez(f'{W}/ml.npz',O=O); print(sorted(zip(np.round(g[0].feature_importance('gain')/g[0].feature_importance('gain').sum(),3) if False else [],[])) or 'ok')
Q=[q for q in ix(*FIND) if yr[q]>=2009]
for n in(10,20,30):
    for gt in(0,1): c=dict(fam='ML',n=n,gate=gt,buf=1,liq=2e7); print(show(c,rep(Q,*sim(Q,c,sc=O)))); c2=dict(c,fam='RVLM'); print('   同期',show(c2,rep(Q,*sim(Q,c2))))
