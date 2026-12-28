// 匯出日線：現存股用 Yahoo 原始列（清理在 Python 做），已下市股用第十四輪的還原日線
process.env.R14DATA=process.argv[2]; const fs=require('fs'),path=require('path'),zlib=require('zlib');
const U=require('./round14/univ.js'),R=require('./round12/data.js');
const snap=JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[3])));const out=process.argv[4];fs.mkdirSync(out,{recursive:true});
const L=U.loadAll(snap);const w=(c,o)=>fs.writeFileSync(path.join(out,c+'.json'),JSON.stringify(o));
const nm={};let n=0;for(const u of snap.uni){if(snap.px[u.code]){w(u.code,{src:'yf',r:snap.px[u.code]});nm[u.code]=u.name;n++}}
for(const [c] of U.rd('cur_codes')){if(snap.px[c])continue;const r=U.rd('yf/'+c);if(r){w(c,{src:'yf',r});n++}}
for(const X of L.dead){w(X.code,{src:'dead',b:X.bars.map(b=>[b.t,b.o,b.c,b.val,b.raw]),term:X.term||null});nm[X.code]=X.name}
for(const X of L.scr)nm[X.code]=X.name;
const red={};for(const [c,l] of L.E)for(const e of l)if(e.kind==='減資')(red[c]=red[c]||[]).push(e.d);
const M=R.toBars(snap.px['^TWII']);
fs.writeFileSync(out+'/../meta.json',JSON.stringify({nm,red,tr:snap.tr,S:L.S,cal:Object.keys(snap.tr).filter(d=>d<='2026-12-21').sort(),dead:L.dead.map(x=>x.code)}));
console.log(n,JSON.stringify(L.S).slice(0,600));
