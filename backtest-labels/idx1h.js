const fs=require('fs'),TT=require('/home/user/stock-war-room/tt.js');
const j=JSON.parse(fs.readFileSync('/home/user/d/fugle-books/y_^TWII_60m_730d.json'));
const TW=8*3600e3,ymd=t=>new Date(t+TW).toISOString().slice(0,10),mi=t=>{const d=new Date(t+TW);return d.getUTCHours()*60+d.getUTCMinutes()};
const b=Array.isArray(j)?j:j.bars;const o={};const days=[...new Set(b.map(x=>ymd(x.t)))].filter(d=>d>='2025-12-01');
for(const d of days){const c=b.filter(x=>ymd(x.t)<d||(ymd(x.t)===d&&mi(x.t)<=720)).slice(-1700);const r=TT.targetTrend(c,10);o[d]=r&&r.ready?r.trend:0}
fs.writeFileSync('idx1h.json',JSON.stringify(o));console.log(b[0],days.length,days.slice(-1),Object.values(o).reduce((a,x)=>(a[x]=(a[x]||0)+1,a),{}));
