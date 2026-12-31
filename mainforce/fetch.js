/* 證交所公開的融資融券餘額，每週最後一個交易日一張。node fetch.js <第幾份 0-3> */
'use strict';
const fs=require('fs'),path=require('path'),zlib=require('zlib'),OUT=path.join(__dirname,'out');fs.mkdirSync(OUT,{recursive:true});
const UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36'},sleep=ms=>new Promise(r=>setTimeout(r,ms));
const k=+process.argv[2],L=JSON.parse(fs.readFileSync(path.join(__dirname,'weeks.json'))).filter((_,i)=>i%4===k),fail=[];
const get=async u=>{let e;for(let a=0;a<4;a++){try{const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(40000)});if(!r.ok)throw Error('HTTP '+r.status);const j=await r.json();if(Math.max((j.data||[]).length,...(j.tables||[]).map(t=>(t.data||[]).length),0)<50)throw Error('空的 '+(j.stat||''));return j}catch(x){e=x;await sleep(8000*(a+1))}}throw e};
(async()=>{let bad=0;for(const d of L){try{const j=await get(`https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${d.replace(/-/g,'')}&selectType=ALL&response=json`);
if(j.date&&j.date!==d.replace(/-/g,''))throw Error('日期不符 '+j.date);fs.writeFileSync(path.join(OUT,`twse-margin_${d}.json.gz`),zlib.gzipSync(JSON.stringify(j)));bad=0}catch(e){fail.push([d,e.message]);console.log('失敗',d,e.message);if(++bad>=10)break}await sleep(3000)}
fs.writeFileSync(path.join(OUT,`fail-${k}.json`),JSON.stringify(fail));console.log('完成',fs.readdirSync(OUT).length,'失敗',fail.length)})();
