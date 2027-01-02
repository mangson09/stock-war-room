"""可核對帳（C06 第 5 題）。開盤前就排好買哪些、賣哪些、每檔多少；買不到留現金、賣不掉留在帳上，看到開盤後不補位。
總資金＝1，每檔目標 4.5%（合計 45%），月中隨市值變動。紙上每檔 10 萬元，只用來判斷成交量夠不夠。
買價取開盤與前 30 分鐘均價較高者，賣價取較低者。每日淨值只往後加，不回頭改。"""
import numpy as np
from base import BUY,SELL,limit_up,limit_dn
W,N,NEED=.045,10,2_000_000; EB,ES=.001925,.002925
def new(D0): return dict(date=D0,cash=1.,pos={},nav=[[D0,1.]],log=[])
def plan(B,target,gate):
    """target：依名次排好的最終 10 檔（續抱優先、同產業上限已套用）"""
    t=target if gate else []; return dict(keep=[x for x in t if x in B['pos']],new=[x for x in t if x not in B['pos']],sell=[x for x in B['pos'] if x not in t],size=round(W*B['nav'][-1][1],6),cash=round(B['cash'],6),asof=B['date'])
def fell10(nav):
    """收盤淨值曾經從歷來高點（含期初本金）跌到 10% 以上；用八位小數的整數比，剛好 10% 也算"""
    hi=0
    for _,v in nav:
        x=round(v*10**8); hi=max(hi,x)
        if 10*x<=9*hi: return True
    return False
def batch(V,D0,target,stay,gate):
    """這一批的盤前計畫。V 會記下暫停日。帳沒更新到 D0＝不知道真正持股：不新買、不調權，原定新買留在 missed 算進成交率分母；
    舊股只照開盤前就存好的前 20 名（stay）決定去留"""
    p=plan(V,target,gate); V['paused']=V.get('paused') or (D0 if fell10(V['nav']) else None)
    if V['paused']: p['new']=[]
    if V['date']!=D0: s=stay if gate else []; p.update(gap=f"可核對帳只更新到 {V['date']}：{V.get('wait')}",missed=p['new'],new=[],keep=[],stay=s,sell=[x for x in V['pos'] if x not in s])
    return p
def verify(B,b,cohorts,P,five,paid=lambda x,day:None):
    cal=P.cal; last=len(cal)-1; by={cal.index(c['D0'])+1:c for c in cohorts if not c.get('late') and c['D0'] in cal and b in c.get('plan',{})}; pos=B['pos']; B.pop('wait',None); mark={}
    adj=lambda i,j,v:P.O[i,j]*v/P.RO[i,j]
    gone=[x for x in pos if x not in P.at]
    if gone: B['wait']='、'.join(gone)+' 抓不到股價'; return
    for x in pos: w=P.C[:cal.index(B['date'])+1,P.at[x]]; mark[x]=w[~np.isnan(w)][-1]
    for i in range(cal.index(B['date'])+1,last+1):
        c=by.get(i); p=c['plan'][b] if c else dict(keep=[],new=[],sell=[],size=0)
        if c:
            for x in pos: pos[x]['out']=x not in p['stay'] if p.get('gap') else x in p['sell']
        for x in list(pos):                                             # 下市或長期停牌：滿 20 天沒有成交，有官方換回比例就結清，沒有就留在帳上標待核
            j=P.at.get(x); q=pos[x]; q['idle']=0 if j is None or P.C[i,j]>0 else q.get('idle',0)+1
            if q['idle']>=20 and (g:=paid(x,cal[i])) is not None: got=q['value']*g; B['cash']+=got; B['log'].append(dict(date=cal[i],code=x,kind='賣出',status='成交',why='下市結清',ret=round(float((got+q['back'])/q['cost']-1),4))); del pos[x]; mark.pop(x)
            elif q['idle']==20: B['log'].append(dict(date=cal[i],code=x,kind='觀察',status='連續 20 天沒有成交，待核'))
        out=[x for x in pos if pos[x].get('out')]; ask=out+p['keep']+p['new']; dead=[x for x in ask if x not in P.at and x in pos]
        if dead: B['wait']='、'.join(dead)+' 抓不到股價'; return
        if i==last and any(P.C[i,P.at[x]]>0 and not P.O[i,P.at[x]]>0 for x in ask if x in P.at): B['wait']=f'{cal[i]} 的開盤價還沒到'; return
        side={x:'賣' for x in out}|{x:'買' for x in p['new']}|{x:'買' if pos[x]['value']<p['size'] else '賣' for x in p['keep'] if x in pos}
        def block(x):
            j=P.at.get(x)
            if j is None: return '抓不到股價'
            if not P.O[i,j]>0: return '停牌或沒有開盤成交'
            if side[x]=='買' and limit_up(1+P.G[i,j],1): return '開盤漲停'
            if side[x]=='賣' and limit_dn(1+P.G[i,j],1): return '開盤跌停'
        F={}
        for x in side:
            if block(x): continue
            f=five(x,cal[i])
            if f is None and last-i<=20: B['wait']=f'{x} {cal[i]} 的 5 分線還沒抓到'; return
            F[x]=f or {}
        def price(x):
            """回傳 (成交價, 狀態, 原因)"""
            w=block(x); f=F.get(x) or {}; o=P.RO[i,P.at[x]] if x in P.at else None
            if w: return None,'待核' if w=='抓不到股價' else '未成交',w
            if not f: return None,'待核','沒有前 30 分鐘資料'
            if not f.get('avg'): return None,'未成交','前 30 分鐘沒有成交'
            if f['value']<NEED: return None,'未成交' if f['most']<NEED else '待核','前 30 分鐘成交金額不到 200 萬元' if f['most']<NEED else '前 30 分鐘成交金額在 200 萬元上下'
            return (max if side[x]=='買' else min)(o,f['avg']),'成交',''
        def note(x,kind,st,why='',v=None,amt=None):
            f=F.get(x) or {}; r=dict(date=cal[i],code=x,kind=kind,status=st)
            if why: r['why']=why
            if kind=='賣出' and st!='成交':
                for z in reversed(B['log']):
                    if z['code']==x and z['kind']=='賣出':
                        if z['status']!='成交' and z.get('to',z['date'])==(cal[i-1] if i else None): z['to']=cal[i]; return z
                        break
            if not v and f.get('value') is not None: r.update(value30=f['value'],most30=f['most'])
            if v: r.update(price=round(float(v),3),open=round(float(P.RO[i,P.at[x]]),3),avg30=f.get('avg'),value30=f.get('value'),shares30=f.get('shares'),bar=f.get('bar'),weight=round(float(amt),6))
            B['log'].append(r); return r
        def sell(x,part):                                               # part：賣掉現值的幾成
            v,s,why=price(x); q=pos[x]; kind='賣出' if part==1 else '調低'
            if v is None: note(x,kind,s,why); return False
            j=P.at[x]; amt=q['value']*part; got=amt*adj(i,j,v)/mark[x]*(1-SELL); B['cash']+=got; r=note(x,kind,s,'',v,amt)
            if part==1: r.update(ret=round(float((got+q['back'])/q['cost']-1),4),days=i-cal.index(q['buy_date'])+1 if q['buy_date'] in cal else None); del pos[x]; mark.pop(x)
            else: q['value']-=amt; q['back']+=got
            return True
        def buy(x,amt):                                                 # amt 含費用
            v,s,why=price(x); kind='調高' if x in pos else '買進'; amt=min(amt,B['cash'])
            if v is None or amt<=0: note(x,kind,s if v is None else '未成交',why or '現金不足'); return
            j=P.at[x]; a=adj(i,j,v); B['cash']-=amt; note(x,kind,s,'',v,amt)
            if x in pos: q=pos[x]; q['value']=q['value']*a/mark[x]+amt/(1+BUY); q['cost']+=amt; mark[x]=a
            else: pos[x]=dict(buy_date=cal[i],cost=amt,value=amt/(1+BUY),back=0.,peg=1.); mark[x]=a
        for x in out: sell(x,1)
        for x in p['keep']:
            if x in pos:
                d=p['size']-pos[x]['value']
                if d<0: sell(x,-d/pos[x]['value'])
                elif d>0: buy(x,d)
        room=N-len(pos)
        for n,x in enumerate(p['new']):
            if n>=room: note(x,'買進','未成交','舊股賣不掉，沒有空位')
            else: buy(x,p['size'])
        for x,q in pos.items():
            j=P.at[x]
            if P.C[i,j]>0: g=P.C[i,j]/mark[x]; q['value']=float(q['value']*g); q['peg']=float(q['peg']*g); mark[x]=P.C[i,j]
            if q['peg']<.85 and 'stop' not in q: q['stop']=cal[i]; B['log'].append(dict(date=cal[i],code=x,kind='觀察',status='收盤跌破原始買價 15%'))
            if (i,j) in P.fix: B['log'].append(dict(date=cal[i],code=x,kind='觀察',status='價格跳動超過漲跌幅，待核'))
        B['cash']=float(B['cash']); B['nav'].append([cal[i],round(float(B['cash']+sum(q['value'] for q in pos.values())*(1-SELL)),8)]); B['date']=cal[i]
def bench(B,cohorts,tr):
    """45% 含息大盤＋55% 現金：每批名單日收盤調回 45%，不跟著開關退出；最後預留賣出費用"""
    re={c['D0'] for c in cohorts if not c.get('late')}; s=0.; h=1.; o=[]; p=None
    for d,_ in B['nav']:
        if p: s*=tr[d]/tr[p]
        if d in re: x=.45*(s+h)-s; h-=x+(x*EB if x>0 else -x*ES); s+=x
        o.append(s*(1-ES)+h); p=d
    return np.array(o)
def stats(B,cohorts,tr,b='A'):
    v=np.array([x[1] for x in B['nav']]); m=bench(B,cohorts,tr); dd=lambda x:float((x/np.maximum.accumulate(np.maximum(x,x[0]))-1).min()); t=[r for r in B['log'] if r['kind']=='買進']; ok=[r for r in t if r['status']=='成交']; cl=[r['ret'] for r in B['log'] if 'ret' in r]
    miss=sum(len(c['plan'][b].get('missed',[])) for c in cohorts if not c.get('late') and b in c.get('plan',{}))      # 帳沒跟上的批次：原定新買留在分母，列待核
    return dict(ret=float(v[-1]-1),dd=dd(v),mkt=float(m[-1]-1),mdd=dd(m),full=float(tr[B['nav'][-1][0]]/tr[B['nav'][0][0]]*(1-ES)/(1+EB)-1),fill=(len(ok),len(t)+miss),missed=miss,wait=sum(r['status']=='待核' for r in t)+miss,closed=len(cl),avg=float(np.mean(cl)) if cl else None)
