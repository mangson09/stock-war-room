/*
 * 第一批修正的測試：node swing/test-batch1.js
 *   不開新倉、補送前重新核對、「已存好」和「已送出」分開、密碼與轉接、備份還原
 * 全部用假的持倉、假的行情、假的 Telegram，不連網路。WORKER_FILE 可以指定舊版 worker.js 來對照。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { WATCH_LIST, baseRef, fullScan } = require('./fake.js');
const FILE = process.env.WORKER_FILE || path.join(__dirname, '..', 'worker.js');
const D = '2026-12-22', PREV = '2026-12-21', at = (hm, d = D) => Date.parse(`${d}T${hm}:00+08:00`);
const BUY = /可以買|明天買進|買進（照|限價 ≤|照名單|照單買|恢復買進|再進場|進場】|備選|正常風險|加碼買|→ 進場|準備進場/;

(async () => {
  const src = fs.readFileSync(FILE, 'utf8') + '\nexport { swingIntraday, swingReport, swingMorning, ordersWatch, runCheck, swingKick, radarWatch };\nexport const X = { reportRetry: typeof reportRetry === "function" ? reportRetry : null, backupDaily: typeof backupDaily === "function" ? backupDaily : null, dailyMsg };';
  const W = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  const log = console.log, RealNow = Date.now, realTimeout = globalThis.setTimeout;
  let n = 0, bad = 0;
  const ok = (name, c, x) => { n++; if (!c) bad++; log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 700)); };
  // 假環境：kv 內容、送出的訊息、Telegram 要不要失敗、行情
  function mk(kv = {}, more = {}) {
    const E = { kv: JSON.parse(JSON.stringify(kv)), autoBeat: !('beat' in kv),
      sent: [], tg: 'ok', rows: [], puts: 0, urls: [], ttl: {}, meta: {}, putFail: null };
    E.env = { BOT_TOKEN: 'x', CHAT_ID: '1', WAR_KEY: 'k', CAPITAL: '1000000', WATCH_LIST, ...more, KV: {
      get: async (k, t) => (k === 'ref' && E.kv.ref == null ? (t === 'json' ? baseRef(E.rows) : JSON.stringify(baseRef(E.rows))) : E.kv[k] == null ? null : t === 'json' ? JSON.parse(JSON.stringify(E.kv[k])) : typeof E.kv[k] === 'string' ? E.kv[k] : JSON.stringify(E.kv[k])),
      put: async (k, v, o = {}) => { if (E.putFail && E.putFail.test(k)) throw new Error('KV 429'); E.puts++; E.ttl[k] = o.expirationTtl; E.meta[k] = o.metadata; try { E.kv[k] = JSON.parse(v); } catch (e) { E.kv[k] = v; } },
      delete: async k => { delete E.kv[k]; },
      list: async ({ prefix }) => ({ keys: Object.keys(E.kv).filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: E.meta[name] })) }) } };
    return E;
  }
  async function go(E, now, fn) {
    if (E.autoBeat && !E.kv.safeMode && !E.env.MAINT) E.kv.beat = { at: now - 60000 };      // 沒特別指定心跳 = 排程正常：假時鐘的一分鐘前剛跑過
    Date.now = () => now;
    globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, Math.min(ms, 1), ...a);
    globalThis.fetch = async (u, o = {}) => {
      u = String(u); E.urls.push(u);
      if (u.includes('api.telegram.org')) {
        const text = JSON.parse(o.body).text;
        if (E.tg === 'fail') return new Response('{}', { status: 400 });
        E.sent.push(text);
        if (E.tg === 'timeout') { const e = new Error('timeout'); e.name = 'TimeoutError'; throw e; }   // 其實送到了，但沒收到回覆
        return new Response('{}');
      }
      if (u.includes('mis.twse.com.tw')) { if (E.down) throw new Error('連不上'); return new Response(JSON.stringify({ msgArray: E.rows.map(r => ({ tlong: String(now), ...r })) })); }
      if (E.up) return E.up(u, o);
      throw new Error('不連網路 ' + u);
    };
    console.log = () => {};
    try { return await fn(); } finally { console.log = log; Date.now = RealNow; globalThis.setTimeout = realTimeout; }
  }
  const req = (E, p, o = {}, now = at('15:00')) => go(E, now, async () => {
    if (/^\/swing\/ingest/.test(p) && o.body) o = { ...o, body: fullScan(o.body, ((E.kv.swing || {}).positions) || []) };
    const r = await W.default.fetch(new Request('https://w.example' + p, { method: o.body ? 'POST' : 'GET', ...o, headers: o.headers || { 'X-Key': 'k' }, body: o.body ? JSON.stringify(o.body) : undefined }), E.env, {});
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { /* 文字 */ }
    return { status: r.status, j, t, h: r.headers };
  });
  const P = o => ({ id: 'a', code: '9999', name: '測試', mkt: 'tse', date: '2026-10-01', price: 100, shares: 777, A: 4, adj: 1, days: 10, lastDate: PREV, last: 100, stop: 90, initStop: 90, hiClose: 105, ...o });
  const Q = (z, y = 100, o = {}) => [{ c: 't00', z: '30000', y: '30000' }, { c: '9999', z: String(z), y: String(y), b: '', v: '100', u: String(y * 1.1), w: String(y * 0.9), ...o }];
  const cand = { code: '8888', name: '候選股', mkt: 'tse', close: 50, rsi2: 10, rs60: 30, A: 2, ttLower: 40, limit: 51.5, stop: 46.5, riskPct: 9.7 };
  const scan = (date = D, positions = []) => ({ v: 1, date, made: `${date}T06:50:00.000Z`, buyOk: true, cands: [cand], nearMiss: [], hold: [], universe: { fresh: 780 }, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions });
  const radar = (mode = 'eve') => ({ v: 1, mode, date: D, made: mode === 'morn' ? `${D}T00:20:00.000Z` : `${D}T13:45:00.000Z`, score: 3, state: { icon: '🟢', label: '偏多', lvl: 'green', mult: 1 }, tt: { trend: 1, upper: 31000, lower: 29000 }, lights: [], levels: null, us: {},
    head: '進場', A: { swing: '照名單買，每筆正常風險。', swingMult: 1, swingHeld: '已買的照停損線，只看收盤。', hold: '照減碼價賣 1/3。' }, triggers: [{ sym: 'TAIEX', op: '<', p: 29000, why: '跌破日線翻空價 29000（收盤確認後波段帳暫停買進）', dir: -1, key: true }, { sym: 'TAIEX', op: '>', p: 29500, why: '站上日線翻多價（收盤確認後波段帳恢復買進）', dir: 1, key: true }] });

  log('── 一、不開新倉');
  let E = mk({ swing: { closed: [], positions: [P()] } });
  let r = await req(E, '/swing/ingest', { body: scan(D, [{ ...P(), last: 95, lastDate: D, days: 11 }]) });
  ok('收盤推播：大盤多、有候選，也沒有買進字句和股數', E.sent.length === 1 && !BUY.test(E.sent[0]) && !/候選股/.test(E.sent[0]) && /不開新倉/.test(E.sent[0]) && /停損 90/.test(E.sent[0]), E.sent);
  r = await req(E, '/swing/state');
  ok('讀名單：只剩觀察欄位，沒有限價、停損', r.j.scan.buyOk === false && r.j.scan.cands[0].limit === null && r.j.scan.cands[0].stop === null && r.j.cfg.newBuys === false, r.j.scan);
  E = mk({ swing: { scan: scan(PREV), closed: [], positions: [] } });
  await go(E, at('08:36'), () => W.swingMorning(E.env, at('08:36')));
  ok('早上推播：只有買進名單時完全不送', E.sent.length === 0, E.sent);
  E = mk({ swing: { scan: scan(PREV), closed: [], positions: [P({ last: 89, broke: true })] } });
  await go(E, at('08:36'), () => W.swingMorning(E.env, at('08:36')));
  ok('早上推播：該賣的照樣提醒', E.sent.length === 1 && /賣出/.test(E.sent[0]) && !BUY.test(E.sent[0]), E.sent);
  E = mk();
  await req(E, '/radar/ingest', { body: radar() }, at('21:50'));
  ok('雷達推播：舊格式的「照名單買」「進場」不會出現', E.sent.length === 1 && !BUY.test(E.sent[0]) && /不開新倉/.test(E.sent[0]), E.sent);
  r = await req(E, '/radar/state');
  ok('讀雷達：存著的舊文字也清掉', !BUY.test(r.t), r.j);
  E.sent = []; E.rows = [{ c: 't00', z: '30000', y: '29000' }];
  await go(E, at('10:05', '2026-12-23'), () => W.radarWatch(E.env, at('10:05', '2026-12-23')));
  ok('雷達盤中觸發：不叫買', E.sent.length === 1 && !BUY.test(E.sent[0]), E.sent);
  ok('雷達盤中觸發：不會改寫存好的雷達', JSON.stringify(E.kv.radar.cur) === JSON.stringify(radar()), E.kv.radar);
  const sig = { sig: { dir: 1, entry: 100, stop: 90, targets: [110, 120, 130], t: at('09:00') } };
  const dm = [W.X.dailyMsg({ code: 'TAIEX', name: '加權指數', index: true }, sig, false), W.X.dailyMsg({ code: '9999', name: '測試' }, sig, false)];
  ok('大盤翻多、個股翻多：不叫進場', !dm.some(x => BUY.test(x)), dm);
  for (const [v, want] of [['解除限制', true], ['true', false], ['', false]]) {
    E = mk({ swing: { closed: [], positions: [] } }, { NEW_BUYS: v });
    await req(E, '/swing/ingest', { body: scan() });
    ok(`開關值「${v || '空白'}」→ ${want ? '恢復名單' : '照樣限制'}`, /明天買進/.test(E.sent[0]) === want, E.sent);
  }

  log('── 二、舊的賣出提醒不會在待核後補送');
  E = mk({ swing: { closed: [], positions: [P()] } });
  const tick = async (hm, d) => go(E, at(hm, d), () => W.swingIntraday(E.env, at(hm, d)));
  E.tg = 'fail'; E.rows = Q(85); await tick('13:21');
  ok('跌破提醒送失敗：留著等', E.kv.swingFired && E.kv.swingFired.tr.k['a:close'].status === 'failed' && E.sent.length === 0, E.kv.swingFired);
  E.tg = 'ok'; E.rows = Q(85, 60); await tick('13:22');
  ok('下一分鐘參考價對不上：只送「先核對」，舊的叫賣作廢並留原因', E.sent.length === 1 && /先核對/.test(E.sent[0]) && !/777|賣出「全部」/.test(E.sent[0]) && E.kv.swingFired.void.list.length === 1 , [E.sent, E.kv.swingFired]);
  E = mk({ swing: { closed: [], positions: [P()] } });
  E.tg = 'fail'; E.rows = Q(85); await tick('13:21');
  E.tg = 'ok'; E.rows = Q(95); await tick('13:22');
  ok('下一分鐘價格回到停損線上：不補送', E.sent.length === 0, E.sent);
  E = mk({ swing: { closed: [], positions: [P()] } });
  E.tg = 'fail'; E.rows = Q(85); await tick('13:21');
  E.down = true; E.tg = 'ok'; await tick('13:22');
  ok('下一分鐘行情抓不到：先不送舊的叫賣，也不丟掉', !E.sent.some(x => /跌破停損/.test(x)) && !E.kv.swingFired.tr.k['a:close'].void, [E.sent, E.kv.swingFired]);
  E.down = false; E.rows = Q(84); E.sent = []; await tick('13:24');
  ok('行情恢復、還在線下：用最新價格送出', E.sent.length === 1 && /現價 84/.test(E.sent[0]) && /跌破停損/.test(E.sent[0]), E.sent);
  E = mk({ swing: { closed: [], positions: [P()] } });
  E.tg = 'fail'; E.rows = Q(85); await tick('13:21');
  E.kv.swing.positions = [P({ id: 'b', code: '8888' })]; E.tg = 'ok'; await tick('13:22');
  ok('已經記錄賣出：不再補送', !E.sent.some(x => /9999/.test(x)), E.sent);
  E = mk({ swing: { closed: [], positions: [P()] }, swingFired: { pend: { day: '2026-12-22', msgs: { 'a:close': '舊版程式留下的叫賣文字' } } } });
  E.rows = Q(100); await tick('13:22');
  ok('升級前留下的舊格式：作廢', E.sent.length === 0, E.sent);

  log('── 三、處理帳的補送');
  const orders = { date: PREV, set: 's1', rows: [{ code: '9999', name: '測試', b1: 110, b2: null, keep: null, stop: 90, stopBy: '1h' }] };
  const ow = async (hm, d) => go(E, at(hm, d), () => W.ordersWatch(E.env, at(hm, d)));
  const K = () => { const e = mk({ orders }, { FUGLE_KEY: 'f' }); e.up = async () => new Response(JSON.stringify({ data: [{ date: '2026-12-22T09:00:00.000+08:00', open: 95, high: 95, low: 88, close: 88 }] })); return e; };
  E = K(); E.tg = 'fail'; E.rows = Q(89, 100, { h: '95', l: '88' }); await ow('10:02');
  E.tg = 'ok'; await ow('10:07');
  ok('1 小時收盤跌破：過了 3 分鐘照樣補送，並寫明是幾點的提醒', E.sent.some(x => /補送/.test(x) && /10:00 收完/.test(x)), E.sent);
  E = K(); E.tg = 'fail'; await (E.rows = Q(89, 100, { h: '95', l: '88' }), ow('10:02'));
  E.kv.orders = { ...orders, set: 's2', rows: [{ ...orders.rows[0], stop: 80 }] }; E.tg = 'ok'; await ow('10:07');
  ok('掛單表換過：舊價位的提醒作廢', E.sent.length === 0, E.sent);
  E = mk({ orders }); E.tg = 'fail'; E.rows = Q(95, 100, { h: '96', l: '91' }); await ow('13:34');
  E.tg = 'ok'; await ow('13:40'); await ow('13:41');
  ok('收盤總結送失敗：13:35 之後還會補，而且只送一次', E.sent.length === 1 && /收盤對照/.test(E.sent[0]), E.sent);
  // 處理帳日線／1 小時訊號（state.pend）：兩種舊提醒
  const slotDone = { dSlot: '2026-12-22:pre', hSlot: '2026-12-22:1' }, codes = ['TAIEX', 'TPEx', '9001', '9002', '9003', '9004', '9005', '9006', '9007', '9008'];
  const st0 = o => ({ fired: {}, sym: Object.fromEntries(codes.map(c => [c, { ...slotDone, ma60: 1, dTrend: 1, hTrend: 1, dSig: 1, hSig: 5, ...(c === '9001' ? o : {}) }])) });
  const rc = async hm => go(E, at(hm), () => W.runCheck(E.env, at(hm)));
  E = mk({ state: { ...st0({ hSig: 9, hTrend: 1 }), pend: [{ id: 'x', at: at('10:20'), kind: 'h', code: '9001', sig: 7, dir: -1, s: { t: 7, dir: -1, entry: 50, stop: 60, targets: [1, 2, 3] } }] } });
  await rc('10:40');
  ok('翻空提醒沒送成功、之後又翻多：作廢', E.sent.length === 0 && !E.kv.state.pend && E.kv.state.void.length === 1, [E.sent, E.kv.state.void]);
  E = mk({ state: { ...st0({ hSig: 7, hTrend: -1 }), tr: { x: { status: 'failed', tries: 1, first: at('10:26'), at: at('10:26') } }, pend: [{ id: 'x', at: at('10:26'), kind: 'h', code: '9001', sig: 7, dir: -1, s: { t: 7, dir: -1, entry: 50, stop: 60, targets: [1, 2, 3] } }] } });
  await rc('10:40');
  ok('訊號還有效：補送並寫明時間', E.sent.length === 1 && /補送：12\/22 10:26/.test(E.sent[0]), E.sent);
  E = mk({ state: { ...st0({}), pend: [{ m: '舊格式', at: at('10:30') }] } });
  await rc('10:40');
  ok('舊格式沒有代號：作廢', E.sent.length === 0, E.sent);
  E = mk({ state: st0({ dTrend: 1, dLower: 100 }) }); E.rows = [{ c: '9001', z: '99' }]; E.tg = 'fail'; await rc('10:40');
  E.tg = 'ok'; E.rows = [{ c: '9001', z: '105' }]; await rc('10:41');
  ok('盤中跌破沒送成功、價格已回來：不補送', E.sent.length === 0, E.sent);
  E.rows = [{ c: '9001', z: '98' }]; await rc('10:42'); await rc('10:43');
  ok('之後又跌破：會重新提醒，而且只有一次', E.sent.length === 1 && /現價 98/.test(E.sent[0]), E.sent);

  log('── 四、已存好但沒送成功的報告');
  const retry = async hm => go(E, at(hm), () => W.X.reportRetry && W.X.reportRetry(E.env, at(hm)));
  E = mk({ swing: { closed: [], positions: [P()] } }); E.tg = 'fail';
  r = await req(E, '/swing/ingest', { body: scan(D, [{ ...P(), last: 85, lastDate: D, days: 11 }]) }, at('15:00'));
  ok('推播失敗：名單已存、回報沒送成功', r.status === 502 && r.j.saved === true && E.kv.swing.scan.date === D && E.kv.swingPush.status === 'failed', [r, E.kv.swingPush]);
  await go(E, at('15:20'), () => W.swingKick(E.env, at('15:20')));
  ok('15:20 檢查：不重新掃描', !E.urls.some(u => /api\.github\.com/.test(u)), E.urls);
  E.tg = 'ok'; await retry('15:22'); await retry('15:27'); await retry('15:32');
  ok('自動補送一次，不重複', E.sent.length === 1 && /^（補送/.test(E.sent[0]) && /明天要賣/.test(E.sent[0]), E.sent);
  r = await req(E, '/swing/state');
  ok('補送後，網頁和掃描程式看到「已送出」', r.j.pushed === D, r.j.pushed);
  E = mk({ swing: { closed: [], positions: [P()] } }); E.tg = 'fail';
  await req(E, '/swing/ingest', { body: scan(D, [{ ...P(), last: 85, lastDate: D }]) }, at('15:00'));
  E.kv.swing.positions = []; E.tg = 'ok'; await retry('15:22');
  ok('補送前已經記錄賣出：補送內容不再叫賣', E.sent.length === 1 && !/明天要賣/.test(E.sent[0]), E.sent);
  E = mk({ swing: { closed: [], positions: [] } }); E.tg = 'timeout';
  await req(E, '/swing/ingest', { body: scan() }, at('15:00'));
  ok('Telegram 沒回應：記成「不知道有沒有送到」，不馬上重送', E.kv.swingPush.status === 'unknown' && E.sent.length === 1, [E.kv.swingPush, E.sent.length]);
  for (const t of ['15:22', '15:27', '15:32', '15:37']) await retry(t);
  ok('最多只再送一次，並寫明可能已經送到', E.sent.length === 2 && /可能已經送到/.test(E.sent[1]), E.sent);
  E = mk({ swing: { closed: [], positions: [] } }); E.tg = 'fail'; await req(E, '/swing/ingest', { body: scan() }, at('15:00'));
  for (let m = 2; m < 60; m += 5) await retry('16:' + String(m).padStart(2, '0'));
  ok('一直失敗：最多試 6 次就停', E.kv.swingPush.tries === 6, E.kv.swingPush);
  E = mk({ swing: { closed: [], positions: [] } }); E.putFail = /swingPush/;
  try { await req(E, '/swing/ingest', { body: scan() }, at('15:00')); } catch (e) { /* 記不下來就不送 */ }
  for (const t of ['15:22', '15:27']) { try { await retry(t); } catch (e) { /* 同上 */ } }
  ok('紀錄寫不進去：不送，免得一直重複', E.sent.length === 0 && E.kv.swing.scan.date === D, E.sent);
  E = mk({ swing: { closed: [], positions: [] } });
  for (let k = 0; k < 3; k++) await req(E, '/swing/ingest', { body: scan() }, at('15:00') + k * 60000);
  ok('同一天的名單來三次：只推一次', E.sent.length === 1, E.sent.length);
  E = mk({ swing: { scan: scan(), pushed: D, closed: [], positions: [] } }); await retry('15:22');
  ok('升級前已經推過的：不會再推', E.sent.length === 0, E.sent);
  E = mk(); E.tg = 'fail'; await req(E, '/radar/ingest', { body: radar() }, at('21:50'));
  E.tg = 'ok'; await retry('21:57'); await retry('22:02');
  ok('雷達推播失敗：同樣補送一次', E.sent.length === 1 && /總經雷達/.test(E.sent[0]), E.sent);
  E = mk(); E.tg = 'fail'; await req(E, '/radar/ingest', { body: radar('morn') }, at('08:30'));
  E.tg = 'ok'; await retry('10:02');
  ok('盤中不補送過時的盤前報告', E.sent.length === 0, E.sent);

  log('── 五、密碼與轉接');
  const page = { Origin: 'https://mangson09.github.io' }, evil = { Origin: 'https://evil.example' };
  E = mk({ swing: { closed: [], positions: [P()] }, orders }, { FUGLE_KEY: 'f', MAKE_URL: 'https://make.example/secret', SHEET_URL: 'https://sheet.example/secret' });
  E.up = async () => new Response('{"data":[]}');
  for (const [p, o] of [['/test', {}], ['/test', { method: 'POST' }], ['/fugle?symbol=9008&tf=5', {}], ['/swing/state', {}], ['/radar/state', {}], ['/orders', {}], ['/backup/export', {}], ['/backup/list', {}], ['/analyze', { method: 'POST' }], ['/alerts', {}]])
    for (const h of [{}, page, { 'X-Key': 'wrong' }]) {
      r = await req(E, p, { ...o, headers: h });
      if (r.status !== 401 || /9999|secret|測試/.test(r.t)) ok(`${p} 沒有正確密碼要擋`, false, [r.status, r.t]);
    }
  ok('十個要密碼的入口：沒密碼、只有來源、密碼錯，都回 401 且不漏資料', E.sent.length === 0 && !E.urls.length, [E.sent, E.urls]);
  r = await req(E, '/test', { body: {} }, at('16:00'));
  ok('推播測試：有密碼才送，內容沒有持股、檔數', r.status === 200 && E.sent.length === 1 && !/9999|持倉|風險/.test(E.sent[0]), [r.t, E.sent]);
  r = await req(E, '/version', { headers: {} });
  ok('版本頁：只有版本和是否停用', r.status === 200 && Object.keys(r.j).join() === 'ver,mode', r.t);
  const Y = '/?url=' + encodeURIComponent('https://query1.finance.yahoo.com/v8/finance/chart/9008.TW');
  ok('行情轉接：陌生來源擋掉', (await req(E, Y, { headers: {} })).status === 403 && (await req(E, Y, { headers: evil })).status === 403);
  ok('行情轉接：自己的網頁、帶密碼的掃描可以用', (await req(E, Y, { headers: page })).status === 200 && (await req(E, Y)).status === 200);
  ok('行情轉接：允許網站的其他路徑、其他埠擋掉', (await req(E, '/?url=' + encodeURIComponent('https://query1.finance.yahoo.com/other'))).status === 403 && (await req(E, '/?url=' + encodeURIComponent('https://query1.finance.yahoo.com:8443/v8/finance/chart/9008.TW'))).status === 403);
  ok('跨網站讀取：只允許自己的網頁', (await req(E, '/swing/state', { headers: { ...evil, 'X-Key': 'k' } })).h.get('Access-Control-Allow-Origin') === null && (await req(E, '/swing/state', { headers: { ...page, 'X-Key': 'k' } })).h.get('Access-Control-Allow-Origin') === page.Origin);
  E.urls = []; r = await req(E, '/analyze', { body: { a: 1 } });
  ok('送分析：有密碼才轉接，回覆不含真正網址', r.j.ok && E.urls[0] === 'https://make.example/secret' && !/secret/.test(r.t), r.t);
  E = mk(); r = await req(E, '/analyze', { body: { a: 1 } });
  ok('送分析：沒設定網址就停用', r.status === 501, r.t);
  E = mk({ swing: { closed: [], positions: [P()] } }); delete E.env.WAR_KEY; r = await req(E, '/swing/state', { headers: { 'X-Key': 'undefined' } });
  ok('沒設定密碼：全部不給看', r.status === 501, r.t);

  log('── 六、備份與還原');
  const closed = [P({ id: 'c1', code: '7777', sellDate: '2026-12-01', sellPrice: 120, why: '其他', retPct: 19, R: 2, pnl: 1000 })];
  E = mk({ swing: { scan: scan(PREV), pushed: PREV, positions: [P()], closed }, orders });
  await go(E, at('18:03'), () => W.X.backupDaily && W.X.backupDaily(E.env, at('18:03')));
  const T_bk = e => Object.keys(e.kv).filter(k => k.startsWith('bk:2026-12-22')), p1 = E.puts; await go(E, at('18:04'), () => W.X.backupDaily && W.X.backupDaily(E.env, at('18:04')));
  ok('每天 18:00 存一份，同一天只寫一次，40 天後自動刪', T_bk(E).length === 1 && E.puts === p1 && E.ttl[T_bk(E)[0]] === 40 * 86400, Object.keys(E.kv));
  const bk = (await req(E, '/backup/export')).j;
  ok('下載的備份：不含密碼、總資金、名單', bk && bk.data && !/"k"|1000000|cands|WAR_KEY/.test(JSON.stringify(bk)), bk);
  E.kv.swing.positions = [P({ id: 'z', code: '5555' })]; E.kv.swing.closed = []; E.kv.swing.scan = scan(D); delete E.kv.orders;
  E.kv.swingFired = { pend: { day: '2026-12-22', msgs: { 'z:close': { t: '舊的叫賣', at: 1 } } } };
  const before = JSON.stringify(E.kv);
  r = await req(E, '/backup/restore', { body: { backup: bk } });
  ok('先檢查：只列差異，不改資料', r.j && r.j.preview && r.j.lost === 1 && r.j.after.positions === 1 && JSON.stringify(E.kv) === before, r.j);
  r = await require('./fake.js').plant(req)(E, bk);
  const rp = E.kv.swing.positions[0] || {};
  ok('資料跟備份一樣時：比對顯示一致，數字也一樣', r.j.match.swing && r.j.match.orders && rp.id === 'a' && rp.price === 100 && rp.shares === 777 && rp.stop === 90 && E.kv.swing.closed[0].pnl === 1000 && E.kv.orders.rows[0].stop === 90, E.kv.swing);
  ok('還原不送任何通知、不改收盤名單、不動送出紀錄', E.sent.length === 0 && E.kv.swing.scan.date === D && E.kv.swing.pushed === PREV && !!E.kv.swingFired, E.kv.swingFired);
  E.rows = Q(85); await go(E, at('13:21', '2026-12-23'), () => W.swingIntraday(E.env, at('13:21', '2026-12-23')));
  ok('還原後的停損線：只叫你核對，不叫賣', E.sent.length === 1 && /先核對/.test(E.sent[0]) && !/777/.test(E.sent[0]), E.sent);
  const pv = (await req(E, '/swing/state')).j.positions[0].pv;
  await req(E, '/swing/ingest', { body: { ...scan('2026-12-23', [{ ...P(), pv, last: 95, lastDate: '2026-12-23', days: 11 }]), made: '2026-12-23T06:50:00.000Z' } }, at('15:00', '2026-12-23'));
  ok('下一次收盤掃描後恢復正常', E.kv.swing.positions[0].chk === undefined, E.kv.swing.positions[0]);
  const broken = [['改過數字', b => { b.data.positions[0].price = 1; }], ['不是備份檔', b => { b.app = 'x'; }], ['編號夾帶程式碼', b => { b.data.positions[0].id = "a')<script>"; }], ['同一筆兩次', b => { b.data.positions.push(b.data.positions[0]); }], ['數字變文字', b => { b.data.positions[0].stop = '90'; }]];
  for (const [name, f] of broken) { const b = JSON.parse(JSON.stringify(bk)); f(b); r = await req(E, '/backup/restore', { body: { backup: b } }); ok('壞掉的備份拒絕：' + name, r.status === 400, r.t); }

  log('── 七、每分鐘排程整體跑一次');
  E = mk({ swing: { scan: scan(PREV), closed: [], positions: [P()] }, orders, state: st0({}), beat: { at: at('09:59') } }); E.rows = Q(100, 100, { h: '101', l: '99' });
  const jobs = []; await go(E, at('10:00'), async () => { await W.default.scheduled({ scheduledTime: at('10:00') }, E.env, { waitUntil: p => jobs.push(p) }); for (const p of jobs) await p; });
  ok('每分鐘的檢查都能一起跑（掛單表和監控排成一件），沒事就不推播', jobs.length === 10 && E.sent.length === 0, [jobs.length, E.sent]);

  log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
