/*
 * 收盤掃描整段跑一次：node swing/test-scan-run.js
 * 假行情＋真的候選 Worker 程式（假 KV、假 Telegram），不連網路。確認掃描跟 Worker 之間的說明、讀不到持倉、算到一半資料被還原都處理對。
 */
'use strict';
process.env.WAR_KEY = 'k'; process.env.WORKER_URL = 'https://w.example'; process.env.NO_WAIT = '1'; delete process.env.OUT;
const { load, mk, P } = require('./fake.js');
const { main, ymd } = require('./scan.js');
// 時鐘固定在 2026-12-22（二）15:00，不受執行時間影響
const RealDate = Date, FIX = RealDate.parse('2026-12-22T15:00:00+08:00');
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(FIX); } static now() { return FIX; } };
const DAY = 86400e3, day = d => ymd(Date.now() - d * DAY), log = console.log;
const chart = () => { const ts = [], q = { open: [], high: [], low: [], close: [], volume: [] };
  for (let i = 500; i >= 0; i--) { if ([0, 6].includes(new Date(day(i)).getUTCDay())) continue; const c = 100 + Math.sin(i) * 0.5; ts.push(Date.parse(day(i) + 'T09:00:00+08:00') / 1000); q.open.push(c); q.high.push(c + 1); q.low.push(c - 1); q.close.push(c); q.volume.push(5e6); }
  return { chart: { result: [{ meta: {}, timestamp: ts, indicators: { quote: [q] } }] } }; };
(async () => {
  let n = 0, bad = 0;
  const ok = (name, c, x) => { n++; if (!c) bad++; log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x).slice(0, 600)); };
  const W = await load([]), C = chart(), pos = o => P({ lastDate: day(1), ...o });
  // E.stateFail = 讀持倉失敗；E.mid = 掃描抓行情的途中做什麼；E.tg = ok／fail／reset
  async function scan(E, sched) {
    const lines = []; let mid = E.mid; E.calls = 0; process.exitCode = 0; process.env.SCHEDULED = sched ? '1' : '';
    const T = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => T(f, Math.min(ms, 1), ...a);
    globalThis.fetch = async (u, o = {}) => {
      u = String(u);
      if (u.startsWith('https://w.example')) { if (E.stateFail && u.endsWith('/swing/state')) return new Response('{}', { status: 500 }); return W.default.fetch(new Request(u, o), E.env, {}); }
      if (u.includes('api.telegram.org')) { E.calls++; if (E.tg === 'reset') throw new TypeError('reset'); if (E.tg === 'fail') return new Response('{}', { status: 400 }); E.sent.push(JSON.parse(o.body).text); return new Response('{}'); }
      if (u.includes('/v8/finance/chart/')) { if (mid && !u.includes('TWII')) { const f = mid; mid = null; await f(); } return new Response(JSON.stringify(C)); }
      // E.full = 兩個市場的清單都完整，結果才算合格；沒給就是清單抓不到內容
      if (E.full) { const otc = /tpex/.test(decodeURIComponent(u)), N = otc ? 650 : 750, d0 = day(0), tw = `${d0.slice(0, 4) - 1911}${d0.slice(5, 7)}${d0.slice(8)}`; return new Response(JSON.stringify(Array.from({ length: N }, (_, i) => (otc ? { SecuritiesCompanyCode: String(5000 + i), CompanyName: '甲', Date: tw, TradingShares: i < 500 ? '5000000' : '1,000', TransactionAmount: i < 500 ? '500000000' : '100,000', Open: '100', High: '100', Low: '100', Close: '100' } : { Code: String(1101 + i), Name: '甲', Date: tw, TradeVolume: i < 600 ? '5000000' : '1,000', TradeValue: i < 600 ? '500000000' : '100,000', OpeningPrice: '100', HighestPrice: '100', LowestPrice: '100', ClosingPrice: '100' })))); }
      // E.zero = 哪一個市場的清單說 9999 今天零成交
      if (E.zero && (E.zero === 'otc' ? /tpex_mainboard/ : /STOCK_DAY_ALL/).test(decodeURIComponent(u))) { const d0 = day(0), Date = `${d0.slice(0, 4) - 1911}${d0.slice(5, 7)}${d0.slice(8)}`; return new Response(JSON.stringify([E.zero === 'otc' ? { SecuritiesCompanyCode: '9999', CompanyName: '甲', Date, Open: '---', High: '---', Low: '---', Close: '---', TradingShares: '0', TransactionAmount: '0' } : { Code: '9999', Name: '甲', Date, TradeVolume: '0', TradeValue: '0', OpeningPrice: '', HighestPrice: '', LowestPrice: '', ClosingPrice: '' }])); }
      return new Response('[]');
    };
    console.log = (...a) => lines.push(a.join(' '));
    try { await main(); } finally { console.log = log; globalThis.setTimeout = T; }
    const code = process.exitCode; process.exitCode = 0;
    return { log: lines.join('\n'), code };
  }
  let E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [pos({ chk: 'stale', err: '舊' })], closed: [], rev: 'r' } }); E.full = true; let r = await scan(E);
  ok('正常：持倉更新、待核對解除、推播一次', !r.code && /推播平台已接受/.test(r.log) && E.kv.swing.positions[0].lastDate === day(0) && !E.kv.swing.positions[0].chk && E.sent.length === 1, [r, E.kv.swing.positions]);
  ok('公開執行紀錄：沒有持倉代號、名稱、限價', !/9999|測試|限價|777/.test(r.log), r.log);
  r = await scan(E, true);
  ok('已送出：備援排程寫明平台已接受，不重跑', /推播平台已接受/.test(r.log) && E.calls === 0, r);
  for (const [tg, word] of [['fail', /推播失敗/], ['reset', /不確定推播有沒有送到/]]) {
    E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [pos()], closed: [], rev: 'r' } }); E.tg = tg; E.full = true; const a = await scan(E); E.tg = 'ok'; const b = await scan(E, true);
    ok(`名單存好但${tg === 'fail' ? '推播失敗' : '結果不明'}：紀錄不會寫「已經送過」`, /已存好/.test(a.log) && !/平台已接受/.test(a.log) && word.test(b.log) && !/已經送過|平台已接受/.test(b.log), [a, b]);
  }
  // 市場清單是空的（原本這三項用的假資料）：結果不合格，備援一定要重跑，紀錄也不能寫成已經完成
  for (const tg of ['ok', 'fail', 'reset']) {
    E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [pos()], closed: [], rev: 'r' } }); E.tg = tg; const a = await scan(E), rid = E.kv.swing.scan.rid; E.tg = 'ok'; const b = await scan(E, true);
    ok(`空市場、第一次推播${{ ok: '成功', fail: '失敗', reset: '結果不明' }[tg]}：不算合格，備援會重跑，不寫「不重新計算」`, !E.kv.swing.scan.okAt && !E.kv['ok:' + day(0)] && E.kv.swing.scan.rid !== rid && !/不重新計算|已經送過/.test(b.log) && (tg === 'ok' || !/平台已接受/.test(a.log)) && !E.sent.some(x => /✅/.test(x)), [a, b, E.sent]);
  }
  // 主要觸發、備援、手動差不多同時送來：只留一份有效結果
  E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [pos()], closed: [], rev: 'r' } }); r = await scan(E); const p0 = E.kv.swing.scan;
  ok('缺市場清單：存好但不算合格，報告第一行寫缺資料', !p0.okAt && p0.miss.join() === '名單不完整' && /結果：⚠️ 缺資料（名單不完整）/.test(E.sent[0]), [p0.miss, E.sent]);
  E.full = true; r = await scan(E, true); ok('備援排程看到「有名單但缺資料」：會重跑，補齊後送一則更正', E.kv.swing.scan.okAt > 0 && E.sent.length === 2 && /^🔄 更正/.test(E.sent[1]) && /✅ 合格完成/.test(E.sent[1]), [r, E.sent]);
  const keep = E.kv.swing.scan.okAt; r = await scan(E, true); ok('已經合格：備援不再重跑、不再送', E.kv.swing.scan.okAt === keep && E.sent.length === 2 && /不重新計算/.test(r.log), r);
  E.full = false; r = await scan(E); ok('手動重跑剛好缺資料：不會蓋掉合格的結果', E.kv.swing.scan.okAt === keep && !E.kv.swing.scan.partial && /已經有合格的結果/.test(r.log) && E.sent.length === 2, [r, E.sent.length]);
  E.full = true; r = await scan(E); ok('手動重跑也合格：更新資料，但不重複送', E.kv.swing.scan.okAt === keep && E.sent.length === 2, [r, E.sent.length]);
  for (const [zero, bad] of [['tse', true], ['otc', false]]) {
    E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [pos()], closed: [], rev: 'r' } }); E.zero = zero; const b = JSON.stringify(E.kv.swing.positions[0]); r = await scan(E); const { chk, err, ...a } = E.kv.swing.positions[0];
    ok(bad ? '同一個市場的清單說零成交、日線有量：先核對，原本的持倉不動' : '另一個市場的清單說零成交：不是同一檔，不拿來比', bad ? chk === 'data' && /交易所的清單說今天沒有成交，日線卻有/.test(err) && JSON.stringify(a) === b : !chk, E.kv.swing.positions[0]);
  }
  E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [pos()], closed: [], rev: 'r' } }); E.stateFail = true; r = await scan(E);
  ok('讀不到持倉：每筆標先核對，不會寫「都在停損線上」', E.kv.swing.positions[0].chk === 'stale' && /讀不到持倉/.test(E.kv.swing.positions[0].err) && !/都在停損線上面|正常/.test(E.sent[0]) && /先核對/.test(E.sent[0]), [r, E.kv.swing.positions, E.sent]);
  E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [pos()], closed: [], rev: 'r' } });
  E.mid = async () => { E.kv.swing.positions[0] = { ...E.kv.swing.positions[0], chk: 'restored', rs: 'L2', err: '還原', stop: 77 }; E.kv.swing.rev = 'r2'; };
  r = await scan(E);
  ok('抓行情的途中資料被還原：這次的結果不能解除「先核對」', E.kv.swing.positions[0].chk === 'restored' && E.kv.swing.positions[0].stop === 77, E.kv.swing.positions);
  E.mid = null; r = await scan(E);
  ok('下一次讀過還原後的持倉才解除', !E.kv.swing.positions[0].chk && E.kv.swing.positions[0].stop > 77, E.kv.swing.positions);
  E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [pos()], closed: [], rev: 'r' }, safeMode: { at: 1 } }); r = await scan(E);
  ok('停用中：掃描不送，工作顯示失敗', r.code === 1 && /停用|恢復/.test(r.log) && !E.kv.swing.scan, r);
  // 版本對不上（一邊還沒更新、Worker 退回舊版）：掃描不算也不送；Worker 說的格式跟掃描不同就停
  { const f0 = W.default.fetch, as = v => async (q, e, c) => { const x = await f0(q, e, c); if (!new URL(q.url).pathname.endsWith('/state')) return x; const j = await x.json(); if (v === undefined) delete j.scanFmt; else j.scanFmt = v; return new Response(JSON.stringify(j)); }, no = [];
    for (const v of [undefined, 1, 2, 4, '3']) { E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [pos()], closed: [], rev: 'r' } }); E.full = true; const b = JSON.stringify(E.kv.swing); W.default.fetch = as(v); r = await scan(E); W.default.fetch = f0; if (r.code !== 1 || !/版本對不上/.test(r.log) || JSON.stringify(E.kv.swing) !== b || E.sent.length) no.push([v, r]); } ok('新掃描遇到舊 Worker（沒寫格式、格式不同，5 種）：不掃描、不送、工作顯示失敗', !no.length, no); }
  // 掃描途中換掉 Worker（預檢時還是同一版）：舊版不認得帶編號的網址，整份退回；新掃描送出的網址一定帶編號
  { const f0 = W.default.fetch; let seen = []; E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [pos()], closed: [], rev: 'r' } }); E.full = true; const b = JSON.stringify(E.kv.swing);
    W.default.fetch = async (q, e, c) => { const p = new URL(q.url).pathname; if (!/ingest/.test(p)) return f0(q, e, c); seen.push(p); return p === '/swing/ingest' ? f0(q, e, c) : new Response(JSON.stringify({ error: '不支援' }), { status: 404 }); };
    r = await scan(E); W.default.fetch = f0; ok('掃描途中換回舊 Worker：退回 404，持倉不動、不送，工作顯示失敗，寫明版本對不上', r.code === 1 && /版本對不上，沒有存/.test(r.log) && JSON.stringify(E.kv.swing) === b && !E.sent.length && seen.join() === '/swing/ingest/3', [r, seen]); }
  // 處理帳名單：跟 Worker 拿，照樣算；公開的執行紀錄不印；沒設定、讀不到、舊 Worker 都要講出來
  const NAMES = /900\d|範例/, hold = () => E.kv.swing.scan.hold || [];
  E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [], closed: [], rev: 'r' } }); r = await scan(E);
  ok('處理帳：名單跟 Worker 拿，8 檔都有算，執行紀錄沒有代號和名稱', hold().length === 8 && hold().every(h => h.close > 0 && /範例/.test(h.name)) && !E.kv.swing.scan.holdErr && !NAMES.test(r.log), [hold(), r.log]);
  E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [], closed: [], rev: 'r' } }, { WATCH_LIST: '' }); r = await scan(E);
  ok('處理帳：名單沒設定，掃描照存、寫明沒設定', !hold().length && /還沒設定/.test(E.kv.swing.scan.holdErr) && /還沒設定/.test(r.log), [E.kv.swing.scan, r.log]);
  E = mk({ beat: { at: FIX - 60000 }, swing: { positions: [], closed: [], rev: 'r' } }, { WATCH_LIST: '9001 範例一 上市,亂寫 9002' }); r = await scan(E);
  ok('處理帳：有一筆看不懂，其他照算並寫明', hold().length === 1 && /看不懂/.test(E.kv.swing.scan.holdErr) && !NAMES.test(r.log), [E.kv.swing.scan.holdErr, r.log]);
  log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`); process.exit(bad ? 1 : 0);
})();
