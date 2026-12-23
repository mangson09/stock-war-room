import pandas as pd,numpy as np,pickle,json
from day import *
for now in (580,595):
    X=pd.read_csv(f'day{now}.csv');X=X[X.kind=='cand']
    if now==580: print(X[X.r5.abs()>40][['code','day','g','r5','r1','pre','full']])
    X.loc[X.r5.abs()>61.1,['r5','x5']]=np.nan
    print(now,X.groupby('g')[['pre','full','r0','x0','r1','x1','r5','x5']].median().round(2).to_string())
    Z=X[X.g.isin(['可以買','不能買'])];print('5日去掉不可能值',fm(boot(Z.day,Z.x5,Z.g=='不能買')),[(g,fm(boot(q.day,q.x5))) for g,q in Z.groupby('g')])
    P=Z.pivot_table(index='day',columns='g',values=['full','pre','r0','r1'],aggfunc='mean').dropna()
    mk=Z.groupby('day').mk.first().reindex(P.index)
    for t,Q in (('全',P),('跌日',P[mk<=0]),('漲日',P[mk>0])):
        print(t,'天',len(Q),{k:f"{(Q[k]['不能買']<Q[k]['可以買']).mean():.0%}" for k in ['full','pre','r0','r1']})
# 0050 對照
S=pickle.load(open('s.pkl','rb'));
import glob
b={}
for f in glob.glob('/home/user/d/new/cand/0050_*'): 
    for r in json.load(open(f)): b.setdefault(str(pd.Timestamp(r[0]+288e5,unit='ms').date()),[]).append(r)
X=pd.read_csv('day580.csv');X=X[X.kind=='cand']
m={d:(sorted(v)[-1][4]/[r for r in sorted(v) if mins(r[0])>=580][0][1]-1)*100 for d,v in b.items()}
X['y0']=X.r0-X.day.map(m);print('扣0050',[(g,fm(boot(q.day,q.y0))) for g,q in X.groupby('g')])
# 隔日衝：隔天開盤用 0050 
N=pd.read_csv('night.csv');cal=S['cal'];ds=sorted(b);nx={d:ds[i+1] for i,d in enumerate(ds[:-1])}
mo={d:(sorted(b[nx[d]])[0][1]/sorted(b[d])[-1][4]-1)*100 for d in nx};N['y']=N.no-N.day.map(mo)
N.loc[N.y.abs()>12,'y']=np.nan
for g,q in N.groupby('buy'): print('隔日衝 buy',g,'隔開扣0050',fm(boot(q.day,q.y)))
print('差',fm(boot(N.day,N.y,~N.buy)))
T=N[N.why!='大盤1小時空'];print('去掉大盤空的日子 差',fm(boot(T.day,T.y,~T.buy)),'原值差',fm(boot(T.day,T.no,~T.buy)))
# 自選表 候選/不符合
J=json.load(open('days.json'));L=json.load(open('labels.json'));R=[]
for r,l in zip(J['rows'],L):
    f=r['fw'].get('1')
    if l.get('night') and f and r['kind']=='cand' and r['day'] in mo: R.append((r['day'],l['night']['ok'],(f[0]/l['close']-1)*100-mo[r['day']],(f[1]/l['close']-1)*100,(f[0]/l['close']-1)*100))
Q=pd.DataFrame(R,columns=['day','ok','xo','r1','ro']);
for g,q in Q.groupby('ok'): print('自選隔日衝 ok',g,len(q),'隔開',q.ro.mean().round(2),'扣0050',fm(boot(q.day,q.xo)),'隔收',q.r1.mean().round(2))
print('差',fm(boot(Q.day,Q.xo,~Q.ok)))
