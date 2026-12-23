import pickle,json,re,sys,collections
import numpy as np,pandas as pd
sys.path.insert(0,'/home/user/w');from stat_ import *
S=pickle.load(open('s.pkl','rb'));B,cal,idx,mkt,name=S['B'],S['cal'],S['idx'],S['mkt'],S['name']
A=pickle.load(open('aux.pkl','rb'));E=A['E'];T=json.load(open('idx1h.json'))
idx['2026-12-21']=idx.get('2026-12-21') or [39000,39000,39000,None,0]
R=[]
for i in range(8,len(cal)-1):
    d=cal[i]
    if d<'2025-12-22': continue
    L=collections.defaultdict(list)
    for c,b in B.items():
        if not re.match(r'^[1-9]\d{3}$',c) or d not in b or cal[i-1] not in b or b[d][4]<=0: continue
        y=b[cal[i-1]][3]*E.get(c,{}).get(d,1);L[mkt[c] if mkt[c]=='otc' else 'tse'].append((b[d][3]/y*100-100,c,y))
    P=[]
    for l in L.values():
        for g,c,y in sorted(l,reverse=True)[:100]:
            o,h,lo,cl,v=B[c][d]
            if 3<=g<8 and cl>=h*.99 and cl>=10 and v/1000>=2000: P.append((v,c,g))
    P=sorted(P,reverse=True)[:20];Q=[]
    for v,c,g in P:
        pv=[B[c][x] for x in cal[max(0,i-7):i] if x in B[c]]
        if len(pv)<6: continue
        a=sum(x[4] for x in pv[-5:])/5;ra=v/a if a else 0;pl=pv[-1][3]/pv[-2][3]-1>=.095
        n=cal[i+1];nb=B[c].get(n)
        if not nb: continue
        f=E.get(c,{}).get(n,1);cl=B[c][d][3];no,nc=(nb[0]/cl/f-1)*100,(nb[3]/cl/f-1)*100
        if abs(no)>10.6 or abs(nc)>10.6: continue
        why='昨漲停' if pl else '量比不到2倍' if ra<2 else '大盤1小時空' if T.get(d)==-1 else ''
        io,ic=(idx[n][0]/idx[d][3]-1)*100 if n in idx and idx[n][3] else np.nan,(idx[n][3]/idx[d][3]-1)*100 if n in idx and idx[n][3] else np.nan
        Q.append(dict(day=d,code=c,g=g,ra=ra,why=why,no=no,nc=nc,io=io,ic=ic,known=d in T,mk=(idx[d][3]/idx[cal[i-1]][3]-1)*100 if idx[d][3] else np.nan))
    r=0
    for q in sorted([q for q in Q if not q['why']],key=lambda q:-q['ra']): r+=1;q['why']='下單前3' if r<=3 else '符合第4名後'
    R+=Q
X=pd.DataFrame(R);X=X[X.known];X['buy']=X.why.isin(['下單前3','符合第4名後']);X['xo']=X.no-X.io;X['xc']=X.nc-X.ic
print(X.day.min(),X.day.max(),X.day.nunique(),len(X))
def show(t,Y):
    print('##',t)
    for n,g in [*Y.groupby('why'),('【全部不做】',Y[~Y.buy]),('【全部可買】',Y[Y.buy])]:
        if len(g)<5: continue
        print(f'{n:9} n={len(g):5} 隔開 {g.no.mean():+.2f} 扣大盤 {fm(boot(g.day,g.xo))} 開低率{(g.no<0).mean():.0%} | 隔收 {g.nc.mean():+.2f} 扣大盤 {fm(boot(g.day,g.xc))} 跌{(g.nc<0).mean():.0%}')
    print('  不做−可買 隔開',fm(boot(Y.day,Y.xo,~Y.buy)),'隔收',fm(boot(Y.day,Y.xc,~Y.buy)))
show('全部',X);show('隔天大盤漲',X[X.ic>0]);show('隔天大盤跌',X[X.ic<=0]);h='2026-06-22';show('前半',X[X.day<h]);show('後半',X[X.day>=h])
Z=X[~X.why.isin(['大盤1小時空'])];print('同一天裡（都有兩組的日子）');g=Z.groupby('day').buy.nunique();show('同日',Z[Z.day.isin(g[g==2].index)])
X.to_csv('night.csv',index=False)
