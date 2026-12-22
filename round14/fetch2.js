/* 補：2008 年以前的上櫃除權息官網查不到，改用 FinMind 的除權息結果表（只抓 2008 年前就有交易的已下市櫃股票） */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), V = require('./univ.js'); const dir = path.join(V.DIR, 'fmdiv'); fs.mkdirSync(dir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms)); (async () => {
  const type = new Map(); for (const r of V.rd('fm_info').data) if (!type.has(String(r.stock_id))) type.set(String(r.stock_id), r.type); const tw = new Set(); for (const r of V.rd('off/twse_susp').data) tw.add(String(r[2]).trim());
  const L = (V.rd('delist_codes') || []).filter(c => { const r = V.rd('fm/' + c); return r && r.length > 420 && r[0][0] < '2007-12-31' && (type.get(c) !== 'twse' || !tw.has(c)); }); console.log('要補', L.length); let bad = 0;
  for (const c of L) { const f = path.join(dir, c + '.json.gz'); if (fs.existsSync(f)) continue; let ok = false; for (let k = 0; k < 4 && !ok; k++) { try { const r = await fetch(`https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockDividendResult&data_id=${c}&start_date=2000-01-01`, { signal: AbortSignal.timeout(60000) }); if (r.status === 402 || r.status === 429) { await sleep(600e3); continue; } if (!r.ok) throw new Error(r.status); const j = await r.json(); fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(j.data.map(x => [x.date, x.before_price, x.after_price])))); ok = true; } catch (e) { await sleep(8000); } } if (!ok) { bad++; console.log('失敗', c); } await sleep(12500); }
  console.log('完成，失敗', bad); if (bad > 5) process.exit(1);
})();
