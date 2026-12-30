"""可核對帳的測試：一、歷史逐月重播（開盤價都能成交）和另一套簡算比；二、故意製造狀況"""
import sys,os; sys.path[:0]=[os.path.dirname(os.path.abspath(__file__))+'/../bigplayer',os.path.dirname(os.path.abspath(__file__))]
from types import SimpleNamespace as NS
import numpy as np,core,book,copy
def small():
    cal=[f'2026-01-{d:02d}' for d in range(1,11)]; n=12; C=np.full((10,n),100.); O=C.copy(); G=np.zeros((10,n)); codes=[f'{i:04d}' for i in range(n)]
    P=lambda:NS(cal=cal,codes=codes,at={c:i for i,c in enumerate(codes)},C=C.copy(),O=O.copy(),RO=O.copy(),RAW=C.copy(),G=G.copy(),fix=set()); good=lambda x,d:dict(avg=101.,bar='1m',value=5e6,most=6e6,shares=5e4)
    c1=dict(D0=cal[0],plan={}); B=book.new(cal[0]); c1['plan']['A']=book.plan(B,codes[:10],True); assert abs(c1['plan']['A']['size']-.045)<1e-9
    p=P(); p.G[1,0]=.1; p.O[1,1]=np.nan; f=lambda x,d:None if x=='0002' else dict(avg=100.,bar='1m',value=1e6,most=1.5e6,shares=1e4) if x=='0003' else good(x,d)
    b=copy.deepcopy(B); p2=NS(**{**vars(p),'cal':cal[:4],**{k:getattr(p,k)[:4] for k in('C','O','RO','RAW','G')}}); book.verify(b,'A',[c1],p2,f); assert 'wait' in b and b['date']==cal[0]     # 缺 5 分線先等
    f3=lambda x,d:{} if x=='0002' else f(x,d); book.verify(b,'A',[c1],p,f3); st={r['code']:(r['status'],r.get('why')) for r in b['log'] if r['kind']=='買進'}; assert st['0000']==('未成交','開盤漲停') and st['0001'][0]=='未成交' and st['0002'][0]=='待核' and st['0003'][0]=='未成交' and len(b['pos'])==6,st; assert abs(b['cash']-(1-6*.045))<1e-9; r=[r for r in b['log'] if r['status']=='成交'][0]; assert r['price']==101
    # 第二批：賣 4 檔，其中 1 檔跌停；新買 4 檔 → 只能買空位數；隔天賣掉舊股
    b=copy.deepcopy(B); p=P(); c2=dict(D0=cal[4]); q=NS(**{**vars(p),'cal':cal[:5],**{k:getattr(p,k)[:5] for k in('C','O','RO','RAW','G')}}); book.verify(b,'A',[c1],q,good); assert len(b['pos'])==10 and b['date']==cal[4]
    c2['plan']={'A':book.plan(b,codes[2:12],True)}; assert c2['plan']['A']['sell']==codes[:2] and c2['plan']['A']['new']==codes[10:]
    p.G[5,0]=-.1; book.verify(b,'A',[c1,c2],p,good); L=[(r['date'],r['code'],r['kind'],r['status']) for r in b['log'] if r['date']>=cal[5]]; assert (cal[5],'0000','賣出','未成交') in L and (cal[5],'0010','買進','成交') in L and (cal[5],'0011','買進','未成交') in L and (cal[6],'0000','賣出','成交') in L,L; assert '0011' not in b['pos'] and '0000' not in b['pos'] and len(b['pos'])==9
    s=[r for r in b['log'] if r['code']=='0001' and 'ret' in r][0]; want=(100*(1-book.SELL))/(101*(1+book.BUY))-1; print('買 101 賣 100 每筆',round(s['ret'],4),'應約',round(want,4)); assert abs(s['ret']-want)<2e-3
    # 遲到批：不動
    b=book.new(cal[0]); book.verify(b,'A',[{**c1,'late':True}],P(),good); assert not b['pos'] and b['cash']==1
    # 關閉：全賣；跌破 15% 只觀察
    b=copy.deepcopy(B); p=P(); p.C[3:]=80; p.O[4:]=80; p.RO=p.O.copy(); c2['plan']={'A':dict(keep=[],new=[],sell=codes[:10],size=0)}; book.verify(b,'A',[c1,c2],p,good); assert not b['pos'] and sum(r['status'].startswith('收盤跌破') for r in b['log'])==10; print('狀況測試全部通過，全賣後淨值',b['nav'][-1])
def history(y0,y1):
    from lab import W,D,d0,cal,ix,lists,sim,score,P,IND,S,G200
    RAW=np.load(f'{W}/panel.npz')['R']; CC=np.load(f'{W}/panel.npz')['C']; TR=np.load(f'{W}/panel.npz')['tr']; ca=[str(x)[:10] for x in cal]; Q=ix(y0,y1); codes=[str(x) for x in D.codes]; A=score(dict(fam='RVLM')); a=d0[Q[0]]; z=d0[Q[-1]]+15; z=min(z,len(ca)-1); B=book.new(ca[a]); co=[]; five=lambda x,d:dict(avg=None if False else float(D.O[ca.index(d),pos[x]]),bar='1m',value=1e9,most=1e9,shares=1)
    pos={c:i for i,c in enumerate(codes)}; gap=np.where(D.dn,-.1,np.where(D.up,.1,0.))
    def go(e,js):
        lo=a-60; js=sorted(js); s=slice(lo,e+1); f=NS(cal=ca[lo:e+1],at={codes[j]:i for i,j in enumerate(js)},C=CC[s][:,js],O=D.O[s][:,js],RO=D.O[s][:,js],G=gap[s][:,js],fix=set()); book.verify(B,'A',co[-2:],f,five,lambda x,day:float(D.rec[pos[x]]) if D.rec[pos[x]]>=0 and ca.index(day)>=D.last[pos[x]]+20 else None); assert not B.get('wait'),B['wait']
    for q in Q:
        d=d0[q]; need={pos[x] for x in B['pos']}|{pos[x] for c in co[-1:] for v in c['plan'].values() for x in v['keep']+v['new']+v['sell']}
        if co: go(d,need)
        ok=P[q]&np.isfinite(A[q]); own,_=core.choose(A[q],ok,[pos[x] for x in B['pos']],IND,np.ones(S,bool)); co.append(dict(D0=ca[d],plan={'A':book.plan(B,[codes[j] for j in own],bool(G200[d]))}))
    go(z,{pos[x] for x in B['pos']}|{pos[x] for v in co[-1]['plan'].values() for x in v['keep']+v['new']+v['sell']})
    v=np.array([x[1] for x in B['nav']]); L=lists(Q,dict(fam='RVLM',n=10,gate=1,buf=1,liq=2e7,cap=3)); _,nv,_=sim(Q,dict(fam='RVLM',n=10,gate=1,buf=1,liq=2e7,cap=3),L=L); h=np.cumprod(np.r_[1,1+.45*(nv[1:]/nv[:-1]-1)])[:len(v)]; an=lambda x:x[-1]**(245/(len(x)-1))-1; dd=lambda x:(x/np.maximum.accumulate(x)-1).min(); buy=[r for r in B['log'] if r['kind']=='買進']
    tr={ca[i]:float(TR[i]) for i in range(a,z+1)}; k=book.stats(B,co,tr); hd=[r['days'] for r in B['log'] if r.get('days')]
    print(y0,y1,'可核對帳 年',round(an(v)*100,3),'回落',round(dd(v)*100,3),'｜回測每日固定45% 年',round(an(h)*100,3),'回落',round(dd(h)*100,3),'｜45%大盤 總',round(k['mkt']*100,1),'可核對 總',round(k['ret']*100,1),'大盤回落',round(k['mdd']*100,1),'買進',len(buy),'成交',sum(r['status']=='成交' for r in buy),'出清',k['closed'],'賣不掉',sum(r['kind']=='賣出' and r['status']!='成交' for r in B['log']),'最長持有',max(hd))
    if y1>='2026-12':
        M=book.bench(B,co,tr); dates=[x[0] for x in B['nav']]; ii=[dates.index(c['D0']) for c in co]; d6=[(v[ii[i+6]]/v[ii[i]])-(M[ii[i+6]]/M[ii[i]]) for i in range(len(ii)-6)]; print('半年差額 ≤0 比例',round(np.mean(np.array(d6)<=0),3),'最差5%',round(np.quantile(d6,.05)*100,1),'最差',round(min(d6)*100,1),'個百分點；區間數',len(d6))
if __name__=='__main__': small(); history(*sys.argv[1:3]) if len(sys.argv)>2 else None
