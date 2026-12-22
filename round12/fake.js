// 只給本機檢查程式能不能跑：產生假資料快照
const fs=require('fs'),zlib=require('zlib'),path=require('path');let s=7;const r=()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648},g=()=>Math.sqrt(-2*Math.log(r()+1e-12))*Math.cos(6.283*r());
const days=[];for(let d=Date.UTC(2002,0,1,1);d<=Date.UTC(2026,11,21,1);d+=864e5){const w=new Date(d).getUTCDay();if(w&&w<6)days.push(d/1000)}
const mk=[];let x=0;for(const _ of days)mk.push(.0004+.011*g());
const ser=(b,v,p0)=>{let p=p0;const o={t:days,o:[],h:[],l:[],c:[],v:[],a:[],m:{}};let mom=0;days.forEach((_,i)=>{mom=mom*.97+.0004*g();const op=p*(1+.004*g()),c=p*Math.exp(Math.max(-.095,Math.min(.095,b*mk[i]+mom+v*g())));o.o.push(op);o.c.push(c);o.h.push(Math.max(op,c)*(1+.005*r()));o.l.push(Math.min(op,c)*(1-.005*r()));o.v.push(1e6*(1+r()*5));o.a.push(c);p=c});return o};
const px={'^TWII':ser(1,0.0001,5000)},uni=[];for(let i=0;i<300;i++){const c=String(1101+i);px[c]=ser(1,.018,20+i);uni.push({code:c,name:'假'+c,mkt:i%3?'tse':'otc'})}
const tr={};px['^TWII'].t.forEach((t,i)=>{if(t>Date.UTC(2004,5,1)/1000)tr[new Date(t*1000).toISOString().slice(0,10)]=px['^TWII'].c[i]*(1+i*1.2e-4)});
fs.mkdirSync(path.join(__dirname,'data'),{recursive:true});fs.writeFileSync(path.join(__dirname,'data/snap.json.gz'),zlib.gzipSync(JSON.stringify({made:'fake',uni,px,tr,fails:[],log:{},dayAll:{tse:[],otc:[]},ind:{}})));
