import json,pickle,sys
import numpy as np,pandas as pd
sys.path.insert(0,'/home/user/w');from stat_ import *
J=json.load(open('days.json'));L=json.load(open('labels.json'));IX=J['index'];S=pickle.load(open('s.pkl','rb'));cal=S['cal']
mins=lambda t:int((t/1000+28800)%86400//60)
def ixat(d,now,off): # off 0=標籤當下到當天收盤...
    x=IX.get(d)
    if not x: return None
    n=[b for b in x['b'] if mins(b[0])>=now]
    return (n[0][1] if n else None),x['b'][-1][4],x['y']
def build(now):
    R=[]
    for r,l in zip(J['rows'],L):
        z=l.get(f'L{now}');i=ixat(r['day'],now,0)
        if not z or not z['e'] or not i or not i[0]: continue
        k=cal.index(r['day']);e=z['e'];q=dict(code=r['code'],day=r['day'],kind=r['kind'],v=z['v'],any=z['any'],broke=z['broke'],call=z['call'],pre=(z['p']/r['y']-1)*100,full=(l['close']/r['y']-1)*100,mk=(i[1]/i[2]-1)*100,mkpre=(i[0]/i[2]-1)*100,r0=(l['close']/e-1)*100,m0=(i[1]/i[0]-1)*100)
        ic=i[1];c=l['close'];
        nx=IX.get(cal[k+1]) if k+1<len(cal) else None
        if nx and '1' in r['fw']: a=r['fw']['1'];q.update(ro=(a[0]/e-1)*100,mo=(nx['b'][0][1]/i[0]-1)*100,r1=(a[1]/e-1)*100,m1=(nx['b'][-1][4]/i[0]-1)*100)
        n5=IX.get(cal[k+5]) if k+5<len(cal) else None
        if n5 and '5' in r['fw']: q.update(r5=(r['fw']['5'][1]/e-1)*100,m5=(n5['b'][-1][4]/i[0]-1)*100)
        R.append(q)
    X=pd.DataFrame(R)
    X.loc[X.r5.abs()>61.1,'r5']=np.nan  # 5 天漲跌停的極限，超過就是資料錯
    for a in ('0','o','1','5'): X['x'+a]=X['r'+a]-X['m'+a]
    X['g']=X.v.map(lambda v:'可以買' if v=='long' else '不能買' if v in('drop','skip') else '可做空' if v=='short' else '已停損出場')
    return X
def line(n,g):
    if len(g)<5: print(f'{n:8} n={len(g)}');return
    print(f'{n:8} n={len(g):5} 天{g.day.nunique():4} |標籤前 {g.pre.mean():+.2f} 整天 {g.full.mean():+.2f} 整天跌{(g.full<0).mean():.0%} |到收盤 {g.r0.mean():+.2f} 跌{(g.r0<0).mean():.0%} 扣大盤 {fm(boot(g.day,g.x0))} |隔開 {g.xo.mean():+.2f} 隔收 {fm(boot(g.day,g.x1))} 5日 {fm(boot(g.day,g.x5))}')
def show(t,Y):
    print('##',t)
    for n in ('可以買','不能買','可做空','已停損出場'): line(n,Y[Y.g==n])
    line('全部名單',Y);Z=Y[Y.g.isin(['可以買','不能買'])];m=(Z.g=='不能買')
    print('   不能買−可以買 收盤',fm(boot(Z.day,Z.x0,m)),'隔開',fm(boot(Z.day,Z.xo,m)),'隔收',fm(boot(Z.day,Z.x1,m)),'5日',fm(boot(Z.day,Z.x5,m)))
if __name__=='__main__':
  for now in (580,595):
    X=build(now);X.to_csv(f'day{now}.csv',index=False)
    for kd in ('cand','risk'):
        Y=X[X.kind==kd]
        if not len(Y): continue
        print(f'\n==== {now//60}:{now%60:02d} {kd} {Y.day.min()}~{Y.day.max()}');show('全部',Y)
        if kd=='cand' or now==580:
            show('大盤當天漲',Y[Y.mk>0]);show('大盤當天跌',Y[Y.mk<=0])
        if kd=='cand':
            show('標籤當下大盤紅',Y[Y.mkpre>0]);show('標籤當下大盤黑',Y[Y.mkpre<=0]);show('前半',Y[Y.day<'2026-06-22']);show('後半',Y[Y.day>='2026-06-22'])
            line('刪',Y[Y.v=='drop']);line('跳過',Y[Y.v=='skip']);line('即時訊號',Y[Y['any'].notna()&(Y.g=='可以買')]);line('SOP三關',Y[Y['any'].isna()&(Y.g=='可以買')])
            print('不看標籤，只看當下漲跌:');line('當下漲',Y[Y.pre>0]);line('當下跌',Y[Y.pre<=0]);D=Y[Y.g=='不能買'];line('不能買+漲',D[D.pre>0]);line('不能買+跌',D[D.pre<=0])
