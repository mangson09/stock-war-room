/* 抓證交所、櫃買中心每個月最後一個交易日與月中的個股本益比表（當天公布的歷史檔）。兩邊各自排隊，間隔 4 秒。 */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const OUT = path.join(__dirname, 'pe'); fs.mkdirSync(OUT, { recursive: true });
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const sleep = ms => new Promise(r => setTimeout(r, ms)), days = JSON.parse(fs.readFileSync(path.join(__dirname, 'days.json')));
const fail = [];
async function get(url) {
  let e;
  for (let k = 0; k < 4; k++) {
    try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
    catch (x) { e = x; await sleep(10000 * (k + 1)); }
  }
  throw e;
}
async function lane(mk, list, url, ok) {
  let bad = 0;
  for (const d of list) {
    try { const j = await get(url(d)); if (!ok(j)) throw new Error('空的 ' + JSON.stringify(j).slice(0, 120)); fs.writeFileSync(path.join(OUT, `${mk}_${d}.json.gz`), zlib.gzipSync(JSON.stringify(j))); bad = 0; }
    catch (e) { fail.push([mk, d, e.message]); console.log('失敗', mk, d, e.message); if (++bad >= 15) { console.log(mk, '連續失敗 15 次，停止'); break; } }
    await sleep(4000);
  }
}
(async () => {
  const rev = [...days].reverse();
  await Promise.all([
    lane('twse', rev, d => `https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=${d.replace(/-/g, '')}&selectType=ALL&response=json`, j => (j.data || []).length > 100),
    lane('tpex', rev.filter(d => d >= '2007'), d => `https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryDate?date=${encodeURIComponent(d.replace(/-/g, '/'))}&response=json`, j => (j.tables || []).some(t => (t.data || []).length > 50)),
  ]);
  fs.writeFileSync(path.join(OUT, 'fail.json'), JSON.stringify({ made: new Date().toISOString(), fail }));
  console.log('檔案', fs.readdirSync(OUT).length, '失敗', fail.length);
})();
