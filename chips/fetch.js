/* 證交所、櫃買中心公開的歷史籌碼表：外資持股、融資餘額（每月公布日一張）、三大法人週報。node fetch.js <組別> */
'use strict';
const fs=require('fs'),path=require('path'),zlib=require('zlib'),OUT=path.join(__dirname,'out');fs.mkdirSync(OUT,{recursive:true});
const UA={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36'},sleep=ms=>new Promise(r=>setTimeout(r,ms)),D=JSON.parse(fs.readFileSync(path.join(__dirname,'days.json'))),fail=[];
const n=d=>d.replace(/-/g,''),s=d=>encodeURIComponent(d.replace(/-/g,'/')),T=u=>`https://www.twse.com.tw/rwd/zh/${u}&response=json`,P=u=>`https://www.tpex.org.tw/www/zh-tw/${u}&response=json`;
const J={'twse-qfii':[D.d0,d=>T(`fund/MI_QFIIS?date=${n(d)}&selectType=ALLBUT0999`)],'twse-margin':[D.d0,d=>T(`marginTrading/MI_MARGN?date=${n(d)}&selectType=ALL`)],'twse-week':[D.week.filter(d=>d>='2012-05-07'),d=>T(`fund/TWT54U?date=${n(d)}&selectType=ALLBUT0999`)],
'tpex-qfii':[D.d0.filter(d=>d>='2007-07'),d=>P(`insti/qfii?date=${s(d)}`)],'tpex-margin':[D.d0.filter(d=>d>='2007-01'),d=>P(`margin/balance?date=${s(d)}`)],'tpex-week':[D.week,d=>P(`insti/dailyTrade?type=Weekly&sect=AL&date=${s(d)}`)]};
const G={a:['twse-qfii','twse-margin'],b:['twse-week'],c:['tpex-qfii','tpex-margin','fm'],d:['tpex-week']}[process.argv[2]];
const get=async(u,t=40000)=>{let e;for(let k=0;k<4;k++){try{const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(t)});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}catch(x){e=x;await sleep(8000*(k+1))}}throw e};
const rows=j=>Math.max((j.data||[]).length,...(j.tables||[]).map(t=>(t.data||[]).length),0);
const save=(k,j)=>fs.writeFileSync(path.join(OUT,k+'.json.gz'),zlib.gzipSync(JSON.stringify(j)));
(async()=>{for(const g of G){if(g==='fm'){for(const [k,q] of [['inst','TaiwanStockTotalInstitutionalInvestors&start_date=2004-01-01'],['margin','TaiwanStockTotalMarginPurchaseShortSale&start_date=2001-01-01'],['tx','TaiwanFuturesInstitutionalInvestors&data_id=TX&start_date=2018-01-01']]){save('fm-'+k,await get('https://api.finmindtrade.com/api/v4/data?dataset='+q,90000));await sleep(3000)}continue}
let bad=0;const [L,u]=J[g];for(const d of L){try{const j=await get(u(d));if(rows(j)<50)throw Error('空的 '+(j.stat||''));save(g+'_'+d,j);bad=0}catch(e){fail.push([g,d,e.message]);console.log('失敗',g,d,e.message);if(++bad>=25){console.log(g,'連續失敗，停止');break}}await sleep(2800)}console.log(g,'完成',fs.readdirSync(OUT).length)}
fs.writeFileSync(path.join(OUT,`fail-${process.argv[2]}.json`),JSON.stringify(fail));console.log('失敗',fail.length)})();
