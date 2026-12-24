// 46 號檔三項的獨立重現（全部假資料、假 KV、假時間，不連網路）。R=程式資料夾
const R=process.env.R,T=require(R+'/swing/fake.js'),{at,mk,go,P,D}=T,c=x=>JSON.parse(JSON.stringify(x));
(async()=>{const W=T.caller(await T.load([],R+'/worker.js')),M=await T.load(['backupDaily'],R+'/worker.js'),S=T.caller(await T.load([],R+'/worker-safe.js'));
const sold=P({id:'c1',code:'7777',sellDate:'2026-12-01',sellPrice:120,why:'其他',retPct:19,R:2,pnl:1000});
const SW={positions:[P()],closed:[sold],rev:'r1'},ORD={date:D,set:`${D}T00:55:00.000Z`,rows:[{code:'9999',name:'測試',b1:94,b2:null,keep:null,stop:90,stopBy:'1h'}]};
const scan={v:1,date:D,made:`${D}T06:50:00.000Z`,cands:[],nearMiss:[],hold:[],universe:{},market:{close:30000,upper:31000,lower:29000,trend:1},positions:[]};
// 第 n 次讀 key 時出事：f(n) 回 '空'、'錯' 或 undefined。真正存的內容不動
const hurt=(E,key,f)=>{const g=E.env.KV.get;let n=0;E.env.KV.get=async(k,t)=>{if(k===key){const m=f(++n);if(m==='空')return null;if(m==='錯')throw new Error('KV GET failed')}return g(k,t)};return()=>{E.env.KV.get=g}};
const MODE=[['正常',()=>0],['第一次讀空',n=>n===1&&'空'],['第二次讀空',n=>n===2&&'空'],['前兩次讀空',n=>n<=2&&'空'],['一直讀空',()=>'空'],['拋錯',()=>'錯'],['第二次拋錯',n=>n===2&&'錯']];
const ACT=[['收盤掃描','/swing/ingest',scan],['補登','/swing/buy',{code:'9998',name:'另一檔',mkt:'tse',date:D,price:50,shares:10}],['已賣','/swing/sell',{id:'a',price:110,date:D,why:'其他'}],['修改','/swing/edit',{id:'a',shares:5}],['刪除','/swing/delete',{id:'a'}]];
console.log('== 46-1 持倉：動作 / 讀取 / 有沒有 rev -> HTTP, swing 寫入次數, 實存 持倉/已賣, 送出幾則');
for(const [an,p,body] of ACT)for(const rev of [true,false])for(const [mn,f] of MODE){const s=c(SW);if(!rev)delete s.rev;const E=mk({swing:s,orders:ORD});const off=hurt(E,'swing',f),r=await W(E,p,{body});off();const w=E.kv.swing;
console.log([an,mn,rev?'有rev':'無rev',r.status,'寫入 '+(E.n.swing||0),`${w.positions.length}/${w.closed.length}`,'推播 '+E.sent.length,'原持倉'+(w.positions.some(x=>x.id==='a')?'在':w.closed.some(x=>x.id==='a')?'已移到已賣':'不見'),(r.j.error||'').slice(0,40)].join(' | '))}
console.log('== 46-1 內容不合法：掃描存檔');
for(const [n,v] of [['空物件',{}],['缺已賣紀錄',{positions:[P()]}],['壞掉的文字','{壞掉'],['有一筆缺價格',{...SW,positions:[{id:'a',code:'9999'}]}]]){const E=mk({swing:v,orders:ORD}),r=await W(E,'/swing/ingest',{body:scan});console.log([n,r.status,'寫入 '+(E.n.swing||0),'內容'+(JSON.stringify(E.kv.swing)===JSON.stringify(v)?'沒動':'被改掉')].join(' | '))}
console.log('== 46-1 GET /swing/state');
for(const [nm,X] of [['正常版',W],['安全版',S]])for(const [n,kv,f] of [['明確 0 筆',{swing:{positions:[],closed:[]}},()=>0],['沒有這一項',{},()=>0],['有持倉但讀空',{swing:SW},()=>'空']]){const E=mk(kv);const off=hurt(E,'swing',f),r=await X(E,'/swing/state');off();console.log([nm,n,r.status,r.j.positions?`${r.j.positions.length}/${r.j.closed.length}`:'沒有筆數',(r.j.error||'').slice(0,40)].join(' | '))}
console.log('== 46-1 掛單表');
for(const [mn,f] of [['正常',()=>0],['一直讀空',()=>'空'],['拋錯',()=>'錯'],['按存時恢復',n=>n===1&&'空']])for(const [bn,rows] of [['空白表',[]],['正常新表',[{code:'9998',name:'乙',b1:20,b2:null,keep:null,stop:18,stopBy:'1h'}]]]){const E=mk({swing:SW,orders:ORD});const off=hurt(E,'orders',f),g=await W(E,'/orders'),r=await W(E,'/orders',{body:{date:D,rows}});off();console.log([mn,'讀表 '+g.status+' '+(g.j.rows?g.j.rows.length+' 列':'不知道'),'存'+bn,r.status,'寫入 '+(E.n.orders||0),'實存 '+E.kv.orders.rows.length+' 列 '+E.kv.orders.rows.map(x=>x.code)].join(' | '))}
console.log('== 46-2 陣列裡有壞資料');
const run=async(E,t)=>go(E,at(t),()=>M.backupDaily(E.env,at(t))),bks=E=>Object.keys(E.kv).filter(k=>k.startsWith('bk:')).sort();
for(const [n,f] of [['合法',()=>{}],['持倉只有編號和代號',k=>{k.swing.positions[0]={id:'a',code:'9999'}}],['掛單第一批是文字',k=>{k.orders.rows[0].b1='九十四'}]]){const kv=c({swing:SW,orders:ORD});f(kv);const E=mk(kv),a=await W(E,'/backup/export'),b=await S(E,'/backup/export');const file=a.j.data?a.j:await T.file({positions:kv.swing.positions,closed:kv.swing.closed,orders:kv.orders});const r=await W(E,'/backup/restore',{body:{backup:file}});await run(E,'18:00');const k0=bks(E).length;E.kv.swing=c(SW);E.kv.orders=c(ORD);await run(E,'18:01');console.log([n,'下載 '+a.status,'安全版下載 '+b.status,'比對 '+r.status,'18:00 備份 '+k0+' 份','修好後 18:01 '+bks(E).length+' 份',(a.j.error||'').slice(0,60)].join(' | '))}
console.log('== 46-3 今天的備份暫時看不到');
for(const [n,src] of [['資料不同（股數 222）',0],['資料一方讀空',1]]){const E=mk({swing:SW,orders:ORD});await run(E,'18:00');const k=bks(E)[0],s0=E.kv[k].sum,g=E.env.KV.get,l=E.env.KV.list;E.kv.swing.positions[0].shares=222;E.env.KV.get=async(q,t)=>q.startsWith('bk:')||(src&&q==='orders')?null:g(q,t);E.env.KV.list=async o=>({keys:(await l(o)).keys.filter(x=>!x.name.startsWith('bk:'+D))});await run(E,'18:01');E.env.KV.get=g;E.env.KV.list=l;await run(E,'18:02');
console.log([n,'第一份'+(E.kv[k].sum===s0?'沒變':'被換掉'),'第一份股數 '+E.kv[k].data.positions[0].shares,'共 '+bks(E).length+' 份','寫入 '+bks(E).map(x=>E.n[x]).join('+')].join(' | '))}
process.exit()})()
