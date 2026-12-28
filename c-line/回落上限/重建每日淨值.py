import json,numpy as np,os
os.environ['RSW']='/tmp/rs/w'
from engine import Data,stats
import report
from run import GRID,FIND,FINAL
D=Data('/tmp/rs/w/panel.npz','/tmp/rs/w/dead-rev.json'); c=GRID[578]; print(c)
R=json.load(open('/mnt/project-files/revenue-surprise/原始結果/final.json'))['res']
for n,sp in (('找方法2006-2020',FIND),('驗證2021-2026',FINAL)):
    K=D.span(*sp); v,_=D.sim(K,c); r,m=D.monthly(K,v); s=stats(r,m,v,len(v)); o=R[n+'|組合578']['stats']; print(n,{k:(round(float(s[k]),6),round(o[k],6)) for k in('ann','dd','t')},'月差',np.abs(r-np.array(R[n+'|組合578']['r'])).max())
K=D.span('2006-03','2027-01'); nav,_=D.sim(K,c); d0=D.D0[K[0]]
np.savez('/tmp/rs/w/nav578.npz',nav=nav,cal=np.array(D.cal[d0:d0+len(nav)]),tr=D.tr[d0:d0+len(nav)],pts=np.unique([D.D0[i]-d0 for i in K]+[len(nav)-1]))
base=list(D.D0); D.D0=[min(x+1,len(D.cal)-2) if x>=0 else x for x in base]; v,_=D.sim(K,c); print('晚一天全程',v[-1]**(245/len(v))-1,report.drawdown(D,d0,v)['dd'])
