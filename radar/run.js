/*
 * 總經雷達：主程式（GitHub Actions 執行）
 *   node radar/run.js eve       盤後（台北 21:40，融資資料出來後）：算燈號＋下一步，送到 Worker（Worker 推播 Telegram）
 *   node radar/run.js morn      盤前（台北 07:40，美股收盤後）：加上美股、ADR、夜盤重新算一次
 *   node radar/run.js backtest  回測：過去每一天的燈號 → 之後 5／10／20 天加權指數怎麼走
 * 環境變數：WAR_KEY（送 Worker 用，GitHub Secrets）、WORKER_URL、OUT（另存結果檔，測試用）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./history.js');
const M = require('./market.js');
const R = require('./rules.js');

const WORKER = (process.env.WORKER_URL || 'https://stock-proxy.mangshin.workers.dev').replace(/\/+$/, '');
const KEY = process.env.WAR_KEY || '';
const OUTDIR = path.join(__dirname, 'output');
const { pct, fmt, r2 } = R;

// 期交所夜盤（台指期近月）：盤前模式用
async function nightSession() {
  try {
    const r = await fetch('https://openapi.taifex.com.tw/v1/DailyMarketReportFut', { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) });
    const j = await r.json();
    const rows = j.filter(x => (x.Contract || x.ContractCode || '').trim() === 'TX' && /盤後|After/i.test(x.TradingSession || '') && !/\//.test(x.ContractMonth || x['ContractMonth(Week)'] || ''));
    if (!rows.length) { console.log('夜盤：找不到台指期盤後資料，欄位樣本', JSON.stringify(j[0]).slice(0, 400)); return null; }
    rows.sort((a, b) => String(a.ContractMonth || a['ContractMonth(Week)']).localeCompare(String(b.ContractMonth || b['ContractMonth(Week)'])));
    const x = rows[0];
    const n = s => parseFloat(String(s).replace(/,/g, ''));
    return { date: x.Date, month: x.ContractMonth || x['ContractMonth(Week)'], last: n(x.Last || x.SettlementPrice || x.Close), chg: n(x.Change), high: n(x.High), low: n(x.Low) };
  } catch (e) { console.log('夜盤失敗', e.message); return null; }
}

function usSummary(P, d) {
  const g = k => { const a = P.mk[k] || [], j = R.asOf(a, d, true); return j >= 1 ? { d: a[j].d, c: a[j].c, ch: a[j].c / a[j - 1].c - 1 } : null; };
  const o = { spx: g('SPX'), sox: g('SOX'), tsm: g('TSM'), umc: g('UMC'), dxy: g('DXY'), twd: g('TWD'), tnx: g('TNX'), oil: g('OIL') };
  // ADR 換算台股價：台積電 ADR = 5 股、聯電 ADR = 5 股
  const fx = o.twd ? o.twd.c : null;
  if (o.tsm && fx) o.tsm.tw = r2(o.tsm.c * fx / 5);
  if (o.umc && fx) o.umc.tw = r2(o.umc.c * fx / 5);
  return o;
}

// 根據燈號寫「下一步」：給波段帳、處理帳的具體動作
function decide(ev, lv, prev) {
  const s = ev.state, tt = ev.tt || {};
  const ttLong = tt.trend === 1;
  const red = ev.lights.filter(x => x.v < 0 && x.w).sort((a, b) => b.w - a.w), green = ev.lights.filter(x => x.v > 0 && x.w).sort((a, b) => b.w - a.w);
  const A = {};
  // 波段帳：不開新倉、不加碼（Manson 2026-12-23 裁示），這裡只寫市場狀態。要不要解除由 Worker 的設定決定，不在這裡寫買進指示
  A.swing = `目前不開新倉、不加碼。大盤日線${ttLong ? '多' : '空'}，只當觀察。`;
  A.swingMult = 0;
  A.swingHeld = s.lvl === 'red' || s.lvl === 'orange'
    ? '已買的照停損線，只看收盤；不要因為燈號變差就盤中先砍（回測過，提前砍反而賣在低點）。'
    : '已買的照停損線，只看收盤。';
  // 處理帳（舊的深套持股）
  const weak = ev.cover && ev.cover.weak;      // 缺了重要的燈：不照這次的燈號改變做法
  if (weak) A.hold = '這次燈號資料不足，不照燈號改變做法：照掛單表和停損線做。';
  else if (s.lvl === 'green') A.hold = '反彈有力：照處理帳減碼價賣 1/3，最後 1/3 收盤站上日線翻多價就先留著。';
  else if (s.lvl === 'yellow') A.hold = '照處理帳減碼價賣 1/3（掛限價等反彈），其餘照 1 小時收盤停損。';
  else if (ev.bottom) A.hold = '大方向偏空但出現止跌訊號：不要殺低，等反彈到處理帳減碼價再賣 1/3。';
  else A.hold = '偏空：每次反彈到處理帳減碼價都賣 1/3，不要等；但不在大跌當天追殺（看收盤）。';
  // 一句話結論
  const head = weak ? '先照原本的停損和掛單表做' : s.lvl === 'red' || s.lvl === 'orange' ? '防守，反彈減碼' : ttLong ? '大盤偏多，只觀察' : '觀望';
  // 缺的燈不一樣時，燈號變了可能只是資料不見，不能寫成市場變化
  const lack = x => (x.cover && Array.isArray(x.cover.miss) ? x.cover.miss.map(m => m.k).sort().join() : '不明'), same = !!prev && lack(prev) !== '不明' && lack(prev) === lack(ev);
  const change = !weak && same && prev && prev.state && prev.state.lvl !== s.lvl ? `${prev.state.icon}${prev.state.label} → ${s.icon}${s.label}` : null;
  // 觸發價：盤中加權指數或台幣碰到就重新判斷（Worker 每 5 分鐘檢查）
  const trig = [];
  if (lv) {
    if (lv.up[0]) trig.push({ sym: 'TAIEX', op: '>', p: lv.up[0].p, why: `站上 ${fmt(lv.up[0].p)}（${lv.up[0].why}）`, dir: 1 });
    if (lv.down[0]) trig.push({ sym: 'TAIEX', op: '<', p: lv.down[0].p, why: `跌破 ${fmt(lv.down[0].p)}（${lv.down[0].why}）`, dir: -1 });
  }
  if (tt.upper && !ttLong) trig.push({ sym: 'TAIEX', op: '>', p: Math.round(tt.upper), why: `站上日線翻多價 ${fmt(tt.upper)}`, dir: 1, key: true });
  if (tt.lower && ttLong) trig.push({ sym: 'TAIEX', op: '<', p: Math.round(tt.lower), why: `跌破日線翻空價 ${fmt(tt.lower)}`, dir: -1, key: true });
  return { head, change, A, red: red.slice(0, 4).map(x => x.name), green: green.slice(0, 4).map(x => x.name), triggers: trig };
}

async function backtest(days, P) {
  const tw = P.tw, rows = [];
  for (let i = 60; i < days.length; i++) {
    const ev = R.evaluate(days, i, P, 'morn');
    const j = R.asOf(tw, days[i].date, true);
    if (j < 0 || tw[j].d !== days[i].date) continue;
    const f = n => (j + n < tw.length ? tw[j + n].c / tw[j + 1].o - 1 : null);
    let mae = null; if (j + 10 < tw.length) { let lo = Infinity; for (let k = j + 1; k <= j + 10; k++) lo = Math.min(lo, tw[k].l); mae = lo / tw[j + 1].o - 1; }
    const ma60 = R.smaAt(tw, j, 60);
    const old = ev.tt ? (ev.tt.trend === 1 && tw[j].c >= ma60 ? 1 : ev.tt.trend === -1 && tw[j].c < ma60 ? 0 : 0.5) : 0.5;
    rows.push({ d: days[i].date, j, score: ev.score, lvl: ev.state.lvl, mult: ev.state.mult, bottom: ev.bottom, tt: ev.tt ? ev.tt.trend : 0, old, f5: f(5), f10: f(10), f20: f(20), mae,
      lights: Object.fromEntries(ev.lights.map(x => [x.k, x.v])) });
  }
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const stat = sel => {
    const a = rows.filter(sel);
    const g = k => a.map(r => r[k]).filter(x => x != null);
    return { n: a.length, f5: avg(g('f5')), f10: avg(g('f10')), f20: avg(g('f20')), up10: g('f10').length ? g('f10').filter(x => x > 0).length / g('f10').length : null, mae: avg(g('mae')) };
  };
  const line = (name, s) => `| ${name} | ${s.n} | ${s.f5 == null ? '—' : pct(s.f5)} | ${s.f10 == null ? '—' : pct(s.f10)} | ${s.f20 == null ? '—' : pct(s.f20)} | ${s.up10 == null ? '—' : Math.round(s.up10 * 100) + '%'} | ${s.mae == null ? '—' : pct(s.mae)} |`;
  const hdr = '| 情況 | 天數 | 之後 5 天 | 10 天 | 20 天 | 10 天上漲機率 | 10 天內最大跌幅（平均） |\n|---|---|---|---|---|---|---|';
  const out = [];
  out.push(`# 總經雷達回測（${rows[0].d} ～ ${rows[rows.length - 1].d}，${rows.length} 個交易日）`, '');
  out.push('報酬從「隔天開盤」算到之後第 N 天收盤（燈號在開盤前就知道，不偷看）。', '');
  out.push('## 1. 綜合燈號', '', hdr, line('全部', stat(() => true)));
  for (const L of R.LEVELS) out.push(line(`${L.icon} ${L.label}`, stat(r => r.lvl === L.lvl)));
  out.push(line('🔵 止跌訊號（偏空中出現）', stat(r => r.bottom)));
  out.push('', '### 跟原本大盤燈（日線＋季線）比', '', hdr);
  out.push(line('原本綠燈', stat(r => r.old === 1)), line('原本黃燈', stat(r => r.old === 0.5)), line('原本紅燈', stat(r => r.old === 0)));
  out.push('', '### 日線多的時候（波段帳會買的日子），雷達有沒有幫忙分好壞', '', hdr);
  for (const L of R.LEVELS) out.push(line(`日線多 × ${L.icon} ${L.label}`, stat(r => r.tt === 1 && r.lvl === L.lvl)));
  out.push('', '### 日線空的時候', '', hdr);
  for (const L of R.LEVELS) out.push(line(`日線空 × ${L.icon} ${L.label}`, stat(r => r.tt !== 1 && r.lvl === L.lvl)));
  // 每一盞燈單獨看
  out.push('', '## 2. 每一盞燈單獨看（綠 vs 紅，之後 10 天）', '', '| 燈 | 權重 | 綠燈天數 | 綠燈後 10 天 | 紅燈天數 | 紅燈後 10 天 | 中性後 10 天 | 綠減紅 |', '|---|---|---|---|---|---|---|---|');
  const keys = [...new Set(rows.flatMap(r => Object.keys(r.lights)))];
  const names = {}; R.evaluate(days, days.length - 1, P, 'morn').lights.forEach(x => names[x.k] = x.name);
  const perLight = {};
  for (const k of keys) {
    const g = stat(r => r.lights[k] === 1), rd = stat(r => r.lights[k] === -1), z = stat(r => r.lights[k] === 0);
    const sp = g.f10 != null && rd.f10 != null ? g.f10 - rd.f10 : null;
    perLight[k] = { g, rd, z, sp };
    out.push(`| ${names[k] || k} | ${R.W[k]} | ${g.n} | ${g.f10 == null ? '—' : pct(g.f10)} | ${rd.n} | ${rd.f10 == null ? '—' : pct(rd.f10)} | ${z.f10 == null ? '—' : pct(z.f10)} | ${sp == null ? '—' : pct(sp)} |`);
  }
  // 照燈號調整「大盤部位」：用 0050 這種大盤部位模擬（隔天開盤進出）
  const sim = f => {
    let eq = 1, peak = 1, dd = 0, inv = 0;
    for (let k = 0; k < rows.length - 1; k++) {
      const a = rows[k], j = a.j; if (j + 2 >= tw.length) break;
      const r = tw[j + 2].o / tw[j + 1].o - 1, m = f(a);
      eq *= 1 + m * r - (k > 0 && m !== f(rows[k - 1]) ? Math.abs(m - f(rows[k - 1])) * 0.002 : 0);
      peak = Math.max(peak, eq); dd = Math.min(dd, eq / peak - 1); inv += m;
    }
    const yrs = rows.length / 245;
    return { ret: eq - 1, cagr: Math.pow(eq, 1 / yrs) - 1, dd, inv: inv / rows.length };
  };
  const S = [['一直抱著（買進持有）', () => 1], ['原本大盤燈（綠 100%／黃 50%／紅 0%）', a => a.old], ['只看日線多空', a => a.tt === 1 ? 1 : 0],
    ['總經雷達（綠 100／黃 50／橘 25／紅 0%）', a => a.mult], ['日線多才進場 × 雷達倍數', a => a.tt === 1 ? a.mult : 0], ['日線多才進場 × 雷達（止跌訊號時先放 25%）', a => a.tt === 1 ? a.mult : a.bottom ? 0.25 : 0]];
  out.push('', '## 3. 用燈號決定大盤部位大小（模擬，含進出成本 0.2%）', '', '| 做法 | 總報酬 | 年化 | 最大回檔 | 平均持股 |', '|---|---|---|---|---|');
  const simRes = {};
  for (const [n, f] of S) { const s = sim(f); simRes[n] = s; out.push(`| ${n} | ${pct(s.ret)} | ${pct(s.cagr)} | ${pct(s.dd)} | ${Math.round(s.inv * 100)}% |`); }
  // 最近 30 天的燈號
  out.push('', '## 4. 最近 30 個交易日', '', '| 日期 | 加權 | 分數 | 燈號 | 日線 | 之後 10 天 |', '|---|---|---|---|---|---|');
  for (const r of rows.slice(-30)) { const L = R.LEVELS.find(x => x.lvl === r.lvl); out.push(`| ${r.d} | ${fmt(tw[r.j].c)} | ${r.score} | ${L.icon}${L.label}${r.bottom ? ' 🔵' : ''} | ${r.tt === 1 ? '多' : '空'} | ${r.f10 == null ? '—' : pct(r.f10)} |`); }
  fs.mkdirSync(OUTDIR, { recursive: true });
  fs.writeFileSync(path.join(OUTDIR, 'backtest.md'), out.join('\n') + '\n');
  fs.writeFileSync(path.join(OUTDIR, 'backtest.json'), JSON.stringify({ perLight, simRes, rows: rows.map(r => ({ d: r.d, s: r.score, l: r.lvl, b: r.bottom, tt: r.tt, f10: r.f10 && r2(r.f10 * 100), L: r.lights })) }));
  console.log(out.join('\n'));
}

// 公開的檔案和執行紀錄只准放這幾個欄位（之後新增的欄位不會自動跟著公開）
function publicOut(o) {
  const pick = (x, K) => (x ? Object.fromEntries(K.filter(k => k in x).map(k => [k, x[k]])) : x);
  return { ...pick(o, ['v', 'mode', 'date', 'made', 'score', 'bottom']), state: pick(o.state, ['icon', 'label', 'lvl']), tt: pick(o.tt, ['trend']), ...(o.cover ? { cover: { total: o.cover.total, n: o.cover.n, weak: o.cover.weak, miss: o.cover.miss.map(x => x.name) } } : {}),
    lights: (o.lights || []).map(x => pick(x, ['id', 'key', 'name', 'group', 'v', 'w'])), tw: pick(o.tw, ['close', 'value']), hist: (o.hist || []).map(x => pick(x, ['d', 's', 'l'])) };
}

async function main() {
  const mode = process.argv[2] || 'eve';
  // 每日模式：資料快取不見時只補最近約 9 個月（燈號最多用到 60 天）；回測從 2024-10 開始
  const start = mode === 'backtest' ? undefined : new Date(Date.now() - 270 * 864e5).toISOString().slice(0, 10);
  let D = await H.update({ start }).catch(e => { console.log('補資料失敗', e.message); return H.load(H.DAYS, []); });
  if (!D.length) throw new Error('沒有台股資料');
  // 盤後模式：融資資料大約 21:00 後才公布，還沒有今天的就每 8 分鐘再試（最多 4 次）
  const todayTW = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const dow = new Date(Date.now() + 8 * 3600e3).getUTCDay();
  const hourTW = new Date(Date.now() + 8 * 3600e3).getUTCHours();
  // 只在台北 20:00 以後（今天的融資資料快出來了）才等；白天或清晨手動跑「eve」就直接用最新一天
  for (let k = 0; mode === 'eve' && dow >= 1 && dow <= 5 && hourTW >= 20 && D[D.length - 1].date < todayTW && k < 4; k++) {
    console.log('還沒有今天的融資資料，8 分鐘後再試');
    await new Promise(r => setTimeout(r, 480e3));
    D = await H.update({ start }).catch(() => D);
  }
  console.log('台股資料', D.length, '天，最後', D.length && D[D.length - 1].date, JSON.stringify(D[D.length - 1]));
  const mk = await M.all('5y');
  const P = R.prep(mk);
  if (mode === 'backtest') return backtest(D, P);

  const i = D.length - 1;
  // 保險：加權指數日 K 比證交所資料舊 → 日線多空會算錯，不送出（留著 Worker 裡原本的雷達；08:15／22:15 Worker 會補跑或提醒）
  const twLast = P.tw.length ? P.tw[P.tw.length - 1].d : '沒有資料';
  if (!P.tw.length || twLast < D[i].date) throw new Error(`加權指數日 K 只到 ${twLast}，比證交所的 ${D[i].date} 舊：這次不送出`);
  const ev = R.evaluate(D, i, P, mode);
  const prevEv = i > 0 ? R.evaluate(D, i - 1, P, 'morn') : null;
  const lv = R.levels(P, D[i].date, ev.tt);
  const dec = decide(ev, lv, prevEv);
  const out = {
    v: 1, mode, date: D[i].date, made: new Date().toISOString(), score: ev.score, state: ev.state, bottom: ev.bottom, tt: ev.tt, cover: ev.cover,
    lights: ev.lights, levels: lv, ...dec, us: usSummary(P, mode === 'morn' ? '9999-12-31' : D[i].date),
    night: mode === 'morn' ? await nightSession() : null,
    tw: { close: D[i].twii, value: D[i].value, foreign: D[i].foreign, maint: D[i].maint, fOI: D[i].fOI, red: D[i].red, black: D[i].black, above20: D[i].above20 },
    hist: D.slice(-20).map((x, k) => { const e = R.evaluate(D, D.length - 20 + k, P, 'morn'); return { d: x.date, s: e.score, l: e.state.lvl }; }),
  };
  // 公開的紀錄和檔案只放市場狀態，不放操作建議（進場、照名單買、加減碼）
  const pub = publicOut(out);
  if (ev.cover.miss.length) console.log(`⚠ ${ev.cover.total} 盞燈只有 ${ev.cover.n} 盞有資料，缺：${ev.cover.miss.map(x => x.name).join('、')}`);
  console.log(JSON.stringify(pub, null, 1));
  if (process.env.OUT) { fs.mkdirSync(path.dirname(process.env.OUT), { recursive: true }); fs.writeFileSync(process.env.OUT, JSON.stringify(pub, null, 1)); }
  if (KEY) {
    const r = await fetch(WORKER + '/radar/ingest', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Key': KEY }, body: JSON.stringify(out), signal: AbortSignal.timeout(60000) });
    const a = await r.json().catch(() => ({}));
    console.log('送到 Worker：HTTP', r.status, a.saved ? `已存好；${a.sent ? '推播平台已接受' : a.note || a.push || '沒有推播'}` : a.ok ? `已存好${a.sent ? '，已推播' : '，沒有推播'}` : '沒有存');
    if (!r.ok) process.exitCode = 1;
  }
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { publicOut, decide };
