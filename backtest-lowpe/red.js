const U=require('./round14/univ.js'),{load}=require('./round12/data.js');const {E}=U.events();const o={};for(const [c,l] of E){const r=l.filter(e=>e.kind==='減資').map(e=>e.d);if(r.length)o[c]=r}
const s=load();const ind={};for(const r of (U.rd('fm_info')||{data:[]}).data) ind[r.stock_id]=ind[r.stock_id]||r.industry_category;
const dl={};for(const r of U.rd('fm_delist').data)dl[r.stock_id]=[r.date,r.stock_name];
require('fs').writeFileSync('out/meta.json',JSON.stringify({red:o,tr:s.tr,ind,dl}));console.log(Object.keys(o).length)
