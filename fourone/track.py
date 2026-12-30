"""四合一每月選股：自動算名單、記帳。只記錄，不下單、不推播。規則同 bigplayer/，記帳期間不改。
track.py run [--test YYYY-MM-DD]   名單日（D0）收盤後出名單；之後每次執行更新成交與淨值
兩本帳：A 四合一（主）、B 四合一＋投信（對照）。帳戶是全額投入的淨值，45% 投入另外換算。"""
import sys,os,json,re,time
from datetime import datetime,timedelta
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import base,core
from base import get,TW,BUY,SELL
HERE=os.path.dirname(os.path.abspath(__file__)); base.HERE=HERE; base.REV=REV=f'{HERE}/rev'; N=10; BOOK=dict(A='RVLM',B='RVLMC'); NAME=dict(A='四合一',B='四合一＋投信（對照）')
rd=lambda f,d=None:json.load(open(f'{HERE}/{f}')) if os.path.exists(f'{HERE}/{f}') else d
wr=lambda f,o:json.dump(o,open(f'{HERE}/{f}','w'),ensure_ascii=False,indent=1)
def num(s):
    try: return float(str(s).replace(',','').replace('%',''))
    except ValueError: return np.nan
def js(u,ok,tries=5):
    for k in range(tries):
        try:
            j=json.loads(get(u,2))
            if ok(j): return j
        except Exception as e: print('重試',u[:90],e)
        time.sleep(6*(k+1))
    raise SystemExit('抓不到 '+u)
big=lambda n:lambda j:max([len(j.get('data') or [])]+[len(t.get('data') or []) for t in j.get('tables') or []])>=n
TS='https://www.twse.com.tw/rwd/zh/'
def pe_table(d):
    o={}
    for mk,u in(('twse',f"{TS}afterTrading/BWIBBU_d?date={d.replace('-','')}&selectType=ALL&response=json"),('tpex',f"https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryDate?date={d.replace('-','%2F')}&response=json")):
        j=js(u,big(500 if mk=='tpex' else 700))
        for t in [j]+(j.get('tables') or []):
            fl=[str(x).replace(' ','') for x in t.get('fields') or []]
            if '本益比' not in fl: continue
            ic=next(i for i,x in enumerate(fl) if x in('證券代號','股票代號')); a,b,c=fl.index('本益比'),fl.index('殖利率(%)'),fl.index('股價淨值比')
            for r in t['data']: o[str(r[ic]).strip()]=[num(r[a]),num(r[b]),num(r[c])]
    return o
def foreign(d):
    j=js(f"{TS}fund/MI_QFIIS?date={d.replace('-','')}&selectType=ALLBUT0999&response=json",big(500)); fl=[str(x).replace(' ','') for x in j['fields']]; i=next(i for i,x in enumerate(fl) if '持股比' in x and '尚可' not in x); return {str(r[0]).strip():num(r[i]) for r in j['data']}
def trust(cal,D0):
    """D0 當天或之前結束的最近 4 個完整週，投信買賣超股數"""
    wk={}
    for d in cal: wk.setdefault(datetime.fromisoformat(d).isocalendar()[:2],[]).append(d)
    full=[v for k,v in sorted(wk.items()) if v[-1]<=D0 and (v[-1]!=cal[-1] or datetime.fromisoformat(v[-1]).weekday()==4)][-4:]; o={}
    for v in full:
        j=js(f"{TS}fund/TWT54U?date={v[0].replace('-','')}&selectType=ALLBUT0999&response=json",big(500)); i=[str(x).replace(' ','') for x in j['fields']].index('投信買賣超股數')
        for r in j['data']: o[str(r[0]).strip()]=o.get(str(r[0]).strip(),0)+num(r[i])
        time.sleep(3)
    return o
def back(y,m,n): m-=n; return (y,m) if m>0 else back(y-1,m+12,0)
def make(P,tr,cal,D0,month,R):
    y,m=map(int,month.split('-')); ms=[back(y,m,k) for k in range(37,-1,-1)]; codes=P.codes; k=cal.index(D0); T=[{c:v for mk in('sii','otc') for c,v in (R[mk] if u==(y,m) else rd(f'rev/{mk}-{u[0]-1911}-{u[1]}.json')).items()} for u in ms]
    f=lambda i:np.array([[(t.get(c) or [None]*3)[i] if (t.get(c) or [None]*3)[i] is not None else np.nan for c in codes] for t in T],float); cur,ly=f(0),f(1); no=np.isnan(cur)|np.isnan(ly); cur[no]=ly[no]=np.nan
    X,ok,v=core.price(P.C[:k+1],P.V[:k+1],P.RAW[:k+1]); X.update(core.revenue(cur,ly,[f'{a}-{b:02d}' for a,b in ms]))
    ped=[d for d in cal if d<D0[:8]+'01'][-1]; pe=pe_table(ped); X.update(core.value(np.array([pe.get(c,[np.nan]*3) for c in codes],float)))
    y2,m2=back(int(D0[:4]),int(D0[5:7]),3); q0=base.d0_of(cal,y2,m2); f1=foreign(D0); time.sleep(3); f0=foreign(q0); tw=trust(cal,D0); g=lambda o:np.array([o.get(c,np.nan) for c in codes],float); X['dfor3']=g(f1)-g(f0); X['trust4']=g(tw)*core.ffill(P.RAW)[k]/(20*v+1)
    miss={n:round(float(np.isnan(np.asarray(X[n],float)[ok]).mean()),3) for n in X}; print('股票池',ok.sum(),'缺值比例',miss,'本益比表',ped,'外資',q0,D0)
    if ok.sum()<400 or max(miss[n] for n in('revz','ep','mom12'))>.12: raise SystemExit('資料不完整，不出名單')
    return X,ok,ped
def run():
    test=sys.argv[sys.argv.index('--test')+1] if '--test' in sys.argv else None; now=datetime.now(TW); sf='test-state.json' if test else 'state.json'; st={'cohorts':[]} if test else rd(sf,{'cohorts':[]}); tr=base.index_tr(now.strftime('%Y-%m-%d'),18); cal=sorted(tr)
    y,m=(int(test[:4]),int(test[5:7])) if test else (now.year,now.month); D0=base.d0_of(cal,y,m); py,pm=back(y,m,1); month=f'{py}-{pm:02d}'; want=bool(D0) and (test or (month>='2026-12' and month not in {c['month'] for c in st['cohorts']})); print(now,'最後交易日',cal[-1],'D0',D0,month,'要出名單',bool(want))
    names=rd('names.json',{}); mk=rd('market.json',{}); ind=rd('industry.json',{}); R=None
    k=cal.index(D0) if want else None; ma=float(np.mean([tr[d] for d in cal[k-199:k+1]])) if want else None; gate=bool(want and tr[D0]>ma)
    if want:
        R,nm=base.fetch_rev(py,pm); names.update(nm); prev=[len(rd(f"rev/{q}-{back(py,pm,1)[0]-1911}-{back(py,pm,1)[1]}.json")) for q in('sii','otc')]; print('月營收家數',[len(R[q]) for q in('sii','otc')],'上月',prev)
        if any(len(R[q])<p*.97 for q,p in zip(('sii','otc'),prev)): raise SystemExit('月營收還不完整，不出名單')
        if not test: [wr(f'rev/{q}-{py-1911}-{pm}.json',R[q]) for q in R]
        mk.update({c:'TW' if q=='sii' else 'TWO' for q in R for c in R[q]})
    held={c for co in st['cohorts'][-2:] for b in BOOK for c in co.get('pos',{}).get(b,[])+[x['code'] for x in co['list'].get(b,[])]}; todo=sorted(set().union(held,*R.values()) if want else held); got={}
    if todo:
        def one(c):
            try: r=base.yahoo(f'{c}.{mk[c]}'); return c,base.bars(r) if r else {}
            except Exception as e: print('抓不到',c,str(e)[:80]); return c,{}
        with ThreadPoolExecutor(6) as ex: got={c:b for c,b in ex.map(one,todo) if b}
        print('股價',len(got),'/',len(todo))
        if len(got)<len(todo)*.95: raise SystemExit('股價缺太多，不更新')
    P=base.Px(cal,got)
    if want:
        fresh=np.mean([D0 in got[c] for c in got]); print('D0 有股價',round(fresh,3))
        if fresh<.9: raise SystemExit('D0 的股價還沒到齊')
        c=dict(month=month,D0=D0,made=now.strftime('%Y-%m-%d %H:%M'),gate=gate,index=tr[D0],ma200=round(ma,2),list={},version=os.environ.get('GITHUB_SHA','')[:7]); c['late']=not test and base.is_late(D0,now,cal[-1]); X,ok,c['pe_date']=make(P,tr,cal,D0,month,R); al=[ind.get(x,'?'+x) for x in P.codes]
        last=st['cohorts'][-1] if st['cohorts'] else {}
        for b,fams in BOOK.items():
            s,A=core.score(X,ok,fams); prev=[P.at[x] for x in last.get('pos',{}).get(b,[]) if x in P.at]; _,rk=core.choose(s,ok,prev,al,np.ones(len(ok),bool)); od=[int(j) for j in np.argsort(rk) if ok[j] and np.isfinite(s[j])][:60]; plan,_=core.choose(s,ok,prev,al,np.ones(len(ok),bool)); c['list'][b]=[dict(code=P.codes[j],name=names.get(P.codes[j],P.codes[j]),ind=al[j],rank=int(rk[j])+1,score=round(float(s[j]),4),close=float(P.RAW[k,j]),plan=j in plan,**{f:int(A[f][j]*100) if np.isfinite(A[f][j]) else None for f in fams}) for j in od]
            if not gate: [x.update(plan=False) for x in c['list'][b]]
        st['cohorts'].append(c)
    settle(st,P,tr,cal); st['updated']=now.strftime('%Y-%m-%d %H:%M'); wr(sf,st); wr('names.json',names); wr('market.json',mk); t=report(st,bool(test)); open(f"{HERE}/{'試跑' if test else '紀錄'}.md",'w').write(t); print(t)
def settle(st,P,tr,cal):
    """每批重算：D0 隔天開盤換股，調回等權重；下一批換股當天開盤是這批的終點。帳戶淨值從 1 開始"""
    L=len(cal)-1; C=st['cohorts']
    for q,c in enumerate(C):
        if c.get('done'): continue
        e=cal.index(c['D0'])+1; last=C[q-1] if q else {}; end=cal.index(C[q+1]['D0'])+1 if q+1<len(C) else None
        if e>L: continue
        c.setdefault('pos',{}); c.setdefault('book',{}); c['buy_date']=cal[e]; ind={x['code']:x['ind'] for b in BOOK for x in c['list'][b]}
        for b in BOOK:
            lst=c['list'][b]; old=last.get('book',{}).get(b,{}).get('shares',{}) ; at=lambda x:P.at.get(x); O=lambda x,i:P.O[i,at(x)] if at(x) is not None else np.nan
            if b not in c['pos']:
                if c['gate'] and any(at(x['code']) is not None and P.C[e,at(x['code'])]>0 and not P.O[e,at(x['code'])]>0 for x in lst[:20]): continue   # 開盤價還沒到
                if not c['gate']: c['pos'][b]=[]
                else:
                    can=lambda x:O(x,e)>0 and not P.G[e,at(x)]>=.095; keep=[x['code'] for x in lst if x['code'] in last.get('pos',{}).get(b,[]) and x['rank']<=2*N]; new=[]; ct={}; c.setdefault('skipped',{})[b]=[x['name'] for x in lst if x['plan'] and x['code'] not in keep and not can(x['code'])]
                    for x in keep+[x['code'] for x in lst if x['code'] not in keep and can(x['code'])]:
                        if len(new)<N and ct.get(ind[x],0)<3: new.append(x); ct[ind[x]]=ct.get(ind[x],0)+1
                    c['pos'][b]=new
                c['open']={**c.get('open',{}),**{x:round(float(P.RO[e,at(x)]),2) for x in c['pos'][b] if P.RO[e,at(x)]>0}}
            # 從這批開盤重新估值：前一批的終值 × 換股成本
            v0=last.get('book',{}).get(b,{}).get('end',1.) if q else 1.; w0=last.get('book',{}).get(b,{}).get('endw',{}) if q else {}; new=c['pos'][b]; w={x:1/N for x in new}; cost=sum(max(w.get(x,0)-w0.get(x,0),0)*BUY+max(w0.get(x,0)-w.get(x,0),0)*SELL for x in set(w)|set(w0)); v0*=1-cost; F=core.ffill(P.C) if new else None; stop=c['book'].get(b,{}).get('stop',{}); nav=[]
            base_=lambda x:P.O[e,at(x)] if P.O[e,at(x)]>0 else F[e,at(x)]
            hi=min(L,end-1 if end else L)
            for i in range(e,hi+1):
                nav.append([cal[i],round(v0*(1-len(new)/N+sum(F[i,at(x)]/base_(x) for x in new)/N),6)])
                for x in new:
                    if x not in stop and F[i,at(x)]<base_(x)*.85: stop[x]=cal[i]
            B=c['book'][b]=dict(nav=nav,stop=stop,ret={x:round(float(F[hi,at(x)]/base_(x)-1),4) for x in new})
            if end and end<=L:
                p={x:(P.O[end,at(x)] if P.O[end,at(x)]>0 else F[end,at(x)])/base_(x)/N for x in new}; t=1-len(new)/N+sum(p.values()); B['end']=float(v0*t); B['endw']={x:float(y/t) for x,y in p.items()}; B['ret']={x:round(float(y*N-1),4) for x,y in p.items()}
        if end and end<=L and all('end' in c['book'].get(b,{}) for b in BOOK): c['done']=True
    st['taiex']={d:tr[d] for d in cal if C and d>=C[0]['D0']} if not st.get('taiex') else {**st['taiex'],**{d:tr[d] for d in cal if d>=C[0]['D0']}}
def report(st,test):
    p=lambda v:f'{v*100:+.1f}%'; o=['# 四合一每月選股：記帳'+('（試跑，不計入成績）' if test else ''),'',f"更新：{st['updated']}　只記錄，不下單、不推播。",'']; C=st['cohorts']
    for b in BOOK:
        nav=[x for c in C for x in c.get('book',{}).get(b,{}).get('nav',[])]
        if nav:
            v=np.array([1.]+[x[1] for x in nav]); r=v[1:]/v[:-1]-1; h=np.r_[1,np.cumprod(1+.45*r)]; dd=lambda z:(z/np.maximum.accumulate(z)-1).min(); t=st['taiex']; o+=[f"- **{NAME[b]}**：全額投入 {p(v[-1]-1)}，最大回落 {p(dd(v))}；投入 45% {p(h[-1]-1)}，最大回落 {p(dd(h))}；同期大盤 {p(t[nav[-1][0]]/t[C[0]['D0']]-1)}（到 {nav[-1][0]}）"]
    for c in reversed(C):
        o+=['',f"## {c['month']} 營收｜名單日 {c['D0']}",'',f"- 含息大盤 {c['index']:,.0f}，200 日均線 {c['ma200']:,.0f}："+('**過關，可以買**' if c['gate'] else f"**沒過關（低 {1-c['index']/c['ma200']:.1%}），這個月不買，全部現金**")+('　⚠ 名單在開盤後才產生，不計入成績' if c.get('late') else '')]
        for b in BOOK:
            L=c['list'][b]; pos=c.get('pos',{}).get(b); show=[x for x in L if (x['code'] in pos if pos else x['plan'])] or L[:10]; o+=['',f"### {NAME[b]}"+('' if c['gate'] else '（大盤沒過，下面只是排名前 10，不買）'),'','| 名次 | 股票 | 產業 | 營收 | 便宜 | 低波動 | 走勢 | 收盤 | 開盤買價 | 報酬 |','|---|---|---|---|---|---|---|---|---|---|']
            o+=[f"| {x['rank']} | {x['name']} {x['code']} | {x['ind']} | {x['R']} | {x['V']} | {x['L']} | {x['M']} | {x['close']:g} | {c.get('open',{}).get(x['code'],'—')} | {p(c['book'][b]['ret'][x['code']]) if x['code'] in c.get('book',{}).get(b,{}).get('ret',{}) else '—'} |" for x in show]
            if c.get('skipped',{}).get(b): o+=['','開盤漲停或沒成交，換下一名：'+'、'.join(c['skipped'][b])]
            if c.get('book',{}).get(b,{}).get('stop'): o+=['','收盤跌破買價 15%（成績沒有算停損）：'+'、'.join(f'{x}（{d}）' for x,d in c['book'][b]['stop'].items())]
    return '\n'.join(o+['','記帳不是買進建議。僅供參考，最後決定由你自己負責。',''])
if __name__=='__main__': run()
