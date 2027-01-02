"""兩項修正的測試（Manson 2027-01-02 同意）。python fourone/test_rules.py"""
import sys,os,copy,random; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from types import SimpleNamespace as NS
import numpy as np,book,track
cal=[f'2026-01-{d:02d}' for d in range(1,13)]; codes=[f'{i:04d}' for i in range(24)]
# 一、剛好 10% 要停
N=lambda *v:[[cal[i],x] for i,x in enumerate(v)]
assert .9/1-1>-.10                                                     # 舊寫法漏掉的原因
assert book.fell10(N(1.,.9)) and not book.fell10(N(1.,.90000001)) and book.fell10(N(1.,.89999999))
assert book.fell10(N(1.,1.2,1.08)) and not book.fell10(N(1.,1.2,1.08000001)) and book.fell10(N(1.,.9,1.3)) and not book.fell10(N(1.))
v=book.new(cal[0]); v['nav']=N(1.,.9); v['date']=cal[1]; p=book.batch(v,cal[1],codes[:10],codes[:20],True); assert p['new']==[] and v['paused']==cal[1]
v['nav'].append([cal[2],1.5]); v['date']=cal[2]; p=book.batch(v,cal[2],codes[:10],codes[:20],True); assert p['new']==[] and v['paused']==cal[1]      # 跨月保留
v=book.new(cal[0]); v['nav']=N(1.,.90000001); v['date']=cal[1]; assert len(book.batch(v,cal[1],codes[:10],codes[:20],True)['new'])==10 and v['paused'] is None
# 二、帳正常時，計畫和修改前逐欄相同（舊寫法照抄在這裡）
def old(V,D0,target,gate):
    p=book.plan(V,target,gate); v_=np.array([x[1] for x in V['nav']]); V['paused']=V.get('paused') or (D0 if (v_/np.maximum.accumulate(v_)-1).min()<=-.10 else None); p['new']=[] if V['paused'] else p['new']; return p
random.seed(1); paused=0
for _ in range(20000):
    V=book.new(cal[0]); V['pos']={x:{} for x in random.sample(codes,random.randint(0,10))}; V['nav']=[[cal[0],1.]]+[[cal[i],round(random.uniform(.88,1.1),8)] for i in range(1,random.randint(1,4)+1)]; V['date']=V['nav'][-1][0]; V['cash']=random.random(); t=random.sample(codes,10); g=random.random()<.8; U=copy.deepcopy(V)
    a,b=old(U,V['date'],t,g),book.batch(V,V['date'],t,codes[:20],g); assert a==b and U==V; paused+=bool(V['paused'])
assert 0<paused<20000
# 三、帳落後：不新買、不調權、分母留著、舊股還在
def px(n):
    C=np.full((n,24),100.); return NS(cal=cal[:n],codes=codes,at={c:i for i,c in enumerate(codes)},C=C,O=C.copy(),RO=C.copy(),RAW=C.copy(),G=np.zeros((n,24)),fix=set())
good=lambda x,d:dict(avg=100.,bar='1m',value=5e6,most=6e6,shares=5e4); none=lambda x,d:None; tr={d:1. for d in cal}
def start():
    B=book.new(cal[0]); c1=dict(D0=cal[0],month='m1',plan={'A':book.batch(B,cal[0],codes[:10],codes[:20],True)}); book.verify(B,'A',[c1],px(5),none); assert B['date']==cal[0] and B.get('wait'); return B,c1      # 第一批 5 分線還沒到，帳停在 D0
for gate in(True,False):
    B,c1=start(); c2=dict(D0=cal[4],month='m2'); c2['plan']={'A':book.batch(B,cal[4],codes[5:15],codes[5:24],gate)}; q=c2['plan']['A']; assert q['gap'] and q['new']==q['keep']==[] and q['missed']==(codes[5:15] if gate else [])
    k=book.stats(B,[c1,c2],tr); assert k['fill']==(0,10 if gate else 0) and k['wait']==(10 if gate else 0)
    assert book.stats(B,[c1,{**c2,'late':True}],tr)['fill']==(0,0)     # 遲到批另外算，不重複
    book.verify(B,'A',[c1,c2],px(8),good); assert not B.get('wait') and B['date']==cal[7]; L=[r for r in B['log'] if r['date']>=cal[5]]; assert not [r for r in L if r['kind'] in('買進','調高','調低')]
    assert sorted(B['pos'])==(codes[5:10] if gate else []); k=book.stats(B,[c1,c2],tr); assert k['fill']==(10,20 if gate else 10)      # 補上資料後：第一批 10 格成交；這批仍是 0/10
    c3=dict(D0=cal[7],month='m3',plan={'A':book.batch(B,cal[7],codes[5:15],codes[5:24],True)}); assert 'gap' not in c3['plan']['A'] and len(c3['plan']['A']['new'])==(5 if gate else 10); book.verify(B,'A',[c1,c2,c3],px(10),good); assert len(B['pos'])==10        # 下一批恢復正常
# 四、報表
st=dict(updated='x',taiex=tr,book={'A':B},cohorts=[])
B,c1=start(); c2['plan']={'A':book.batch(B,cal[4],codes[5:15],codes[5:24],True)}; co=[dict(c,gate=True,index=2,ma200=1,list={'A':[],'B':[]},made='x',version='',pe_date='x') for c in(c1,c2)]
t=track.report(dict(updated='x',taiex=tr,book={'A':B},cohorts=co),False); assert '這批不算有效新買' in t and '原定新買 10 格列待核' in t
B['nav']=N(1.,.9); B['date']=cal[1]; t=track.report(dict(updated='x',taiex=tr,book={'A':B},cohorts=co),False); assert '| -10.0% | 暫停新買 |' in t; B['nav']=N(1.,.90000001); t=track.report(dict(updated='x',taiex=tr,book={'A':B},cohorts=co),False); assert '| -10.0% | 沒碰到 |' in t
print('全部通過；2 萬組正常情況的計畫與修改前相同，其中',paused,'組暫停')
