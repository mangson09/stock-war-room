/*
 * 抓基本面資料（一次抓、存進 fund/data，之後回測直接讀，不用重抓）
 * 來源：公開資訊觀測站（舊版 mopsov.twse.com.tw）
 *   rev/   每月營收彙總表（上市 sii、上櫃 otc）：當月營收、去年同月營收、年增率
 *   is/    每季綜合損益表彙總（IFRS，102 年＝2013 年起）：本期淨利、歸屬母公司淨利（年初到該季累計）
 *   bs/    每季資產負債表彙總：權益總計、歸屬母公司權益
 *   ratio/ 每年財務分析彙總表（93 年＝2004 年起）：股東權益報酬率（ROE，每年 4/1 更新）
 * 已經存在的檔案就跳過；遇到「查詢過於頻繁」就等一下再試
 */
'use strict';
const fs = require('fs'), path = require('path');
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36' };
const HOST = 'https://mopsov.twse.com.tw';
const D = path.join(__dirname, 'data'), OUT = path.join(__dirname, 'output');
for (const s of ['rev', 'is', 'bs', 'ratio']) fs.mkdirSync(path.join(D, s), { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const T0 = Date.now(), LIMIT = (Number(process.env.FETCH_MIN) || 260) * 60e3;
const log = [];
const num = s => { const v = parseFloat(String(s).replace(/,/g, '').trim()); return isFinite(v) ? v : null; };

async function get(url, body) {
  for (let k = 0; k < 6; k++) {
    try {
      const opt = { headers: { ...UA }, signal: AbortSignal.timeout(60000) };
      if (body) { opt.method = 'POST'; opt.body = body; opt.headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
      const r = await fetch(url, opt);
      if (r.status === 404) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      let t = buf.toString('utf8');
      if (/charset=big5/i.test(t.slice(0, 3000)) || (t.match(/\uFFFD/g) || []).length > 20) t = new TextDecoder('big5').decode(buf);
      if (/查詢過於頻繁|頻繁|Overrun|SECURITY REASONS/i.test(t.slice(0, 5000)) && !/<table/i.test(t)) { await sleep(30000 * (k + 1)); continue; }
      return t;
    } catch (e) { await sleep(5000 * (k + 1)); }
  }
  return undefined;
}
const clean = s => s.replace(/<br\s*\/?>/gi, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, '').trim();
function rows(html) {
  const out = [];
  for (const tr of html.split(/<tr[\s>]/i).slice(1)) {
    const cells = [], th = [];
    const re = /<(td|th)([^>]*)>([\s\S]*?)(?=<\/?(?:td|th|tr)[\s>]|<\/table|$)/gi; let m;
    while ((m = re.exec(tr))) { const v = clean(m[3]); cells.push(v); if (m[1].toLowerCase() === 'th') th.push(v); }
    out.push({ cells, isHead: th.length > 0 && th.length >= cells.length - 1 });
  }
  return out;
}
const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o));
const done = f => fs.existsSync(f);
const timeUp = () => Date.now() - T0 > LIMIT;

async function revenue(mk, y, m) {
  const f = path.join(D, 'rev', `${mk}-${y}-${m}.json`);
  if (done(f)) return;
  const urls = y >= 102 ? [`${HOST}/nas/t21/${mk}/t21sc03_${y}_${m}_0.html`, `${HOST}/nas/t21/${mk}/t21sc03_${y}_${m}_1.html`] : [`${HOST}/nas/t21/${mk}/t21sc03_${y}_${m}.html`];
  const o = {}; let got = 0, failed = false;
  for (const u of urls) {
    const h = await get(u); await sleep(1500);
    if (h === undefined) { failed = true; continue; }
    if (!h) continue; got++;
    for (const r of rows(h)) { const c = r.cells; if (c.length >= 7 && /^\d{4}$/.test(c[0])) { const cur = num(c[2]), ly = num(c[4]); if (cur != null) o[c[0]] = [cur, ly, num(c[6])]; } }
  }
  if (failed && !Object.keys(o).length) { log.push(`rev ${mk} ${y}/${m} 失敗`); return; }
  save(f, o); log.push(`rev ${mk} ${y}/${m}: ${Object.keys(o).length} 檔（${got} 個檔案）`);
}

const HEADS = { is: new Set(), bs: new Set() };
function pickCols(head, kind) {
  const ix = (pred) => head.findIndex(pred);
  if (kind === 'is') {
    const parent = ix(h => /母公司業主/.test(h) && /(淨利|損益|淨損)/.test(h) && !/綜合/.test(h));
    const total = ix(h => /^本期/.test(h) && /(淨利|稅後|淨損|損益)/.test(h) && !/綜合|每股|歸屬|其他/.test(h));
    return { a: parent, b: total };
  }
  const parent = ix(h => /歸屬於母公司業主之權益/.test(h) && !/負債/.test(h));
  const total = ix(h => /^權益總(計|額)$/.test(h) || /^股東權益總(計|額)$/.test(h));
  return { a: parent, b: total };
}
async function quarterly(kind, mk, y, s) {
  const f = path.join(D, kind, `${mk}-${y}-${s}.json`);
  if (done(f)) return;
  const api = kind === 'is' ? 'ajax_t163sb04' : 'ajax_t163sb05';
  const h = await get(`${HOST}/mops/web/${api}`, `encodeURIComponent=1&step=1&firstin=1&off=1&isQuery=Y&TYPEK=${mk}&year=${y}&season=0${s}`);
  await sleep(3500);
  if (h === undefined) { log.push(`${kind} ${mk} ${y}Q${s} 失敗`); return; }
  const o = {}; let head = null, cols = null;
  for (const r of rows(h || '')) {
    if (r.isHead && r.cells.some(c => /公司代號|代號/.test(c))) { head = r.cells; cols = pickCols(head, kind); head.forEach(x => HEADS[kind].add(x)); continue; }
    const c = r.cells;
    if (cols && /^\d{4}$/.test(c[0])) o[c[0]] = [cols.a >= 0 ? num(c[cols.a]) : null, cols.b >= 0 ? num(c[cols.b]) : null];
  }
  save(f, o); log.push(`${kind} ${mk} ${y}Q${s}: ${Object.keys(o).length} 檔`);
}
async function ratio(mk, y) {
  const f = path.join(D, 'ratio', `${mk}-${y}.json`);
  if (done(f)) return;
  let o = {};
  for (const ifrs of y >= 102 ? ['Y', 'N'] : ['N', 'Y']) {
    const h = await get(`${HOST}/mops/web/ajax_t51sb02`, `encodeURIComponent=1&run=Y&step=1&TYPEK=${mk}&year=${y}&isnew=&firstin=1&off=1&ifrs=${ifrs}`);
    await sleep(3500);
    if (!h) continue;
    let idx = -1;
    for (const r of rows(h)) {
      if (r.isHead) { const j = r.cells.findIndex(c => /權益報酬率/.test(c)); if (j >= 0) idx = j + (r.cells.some(c => /代號/.test(c)) ? 0 : 2); continue; }
      const c = r.cells;
      if (idx >= 0 && /^\d{4}$/.test(c[0]) && c.length > idx) o[c[0]] = num(c[idx]);
    }
    if (Object.keys(o).length) { log.push(`ratio ${mk} ${y}: ${Object.keys(o).length} 檔 (ifrs=${ifrs}, 欄 ${idx}${o['1101'] != null ? '，台泥 ' + o['1101'] : ''})`); break; }
  }
  save(f, o);
}

(async () => {
  const nowY = new Date().getUTCFullYear() - 1911, nowM = new Date().getUTCMonth() + 1;
  const jobs = [];
  for (let y = 93; y <= nowY; y++) for (const mk of ['sii', 'otc']) {
    if (y < nowY) jobs.push(() => ratio(mk, y));
    if (y >= 102) for (let s = 1; s <= 4; s++) if (y < nowY || s <= 3) { jobs.push(() => quarterly('is', mk, y, s)); jobs.push(() => quarterly('bs', mk, y, s)); }
  }
  for (let y = 93; y <= nowY; y++) for (let m = 1; m <= 12; m++) for (const mk of ['sii', 'otc']) if (y < nowY || m < nowM) jobs.push(() => revenue(mk, y, m));
  let n = 0;
  for (const j of jobs) { if (timeUp()) { log.push('時間到，下次接著抓'); break; } await j(); if (++n % 20 === 0) console.log(n, '/', jobs.length, Math.round((Date.now() - T0) / 60e3), 'min'); }
  fs.writeFileSync(path.join(OUT, 'fetch-log.md'), ['# 抓資料紀錄 ' + new Date().toISOString(), '', ...log, '', '## 損益表欄位', [...HEADS.is].join(' | '), '', '## 資產負債表欄位', [...HEADS.bs].join(' | ')].join('\n'));
  console.log(log.slice(-50).join('\n'));
})();
