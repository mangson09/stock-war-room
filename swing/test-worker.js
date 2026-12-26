/*
 * 盤中停損提醒、早晚推播的測試：node swing/test-worker.js
 * 全部用假的持倉和假的行情，不連網路、不推播。WORKER_FILE 可以指定別的檔案（例如拿舊版來對照）。
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const FILE = process.env.WORKER_FILE || path.join(__dirname, '..', 'worker.js');
const H = '減資或分割停牌中，復牌後再重算停損線', D = '2026-12-22', PREV = '2026-12-21', OLD = { lastDate: '2026-12-14' };
const P = o => ({ id: 'a', code: '9999', name: '測試', mkt: 'tse', date: '2026-10-01', price: 100, shares: 777, A: 4, adj: 1, days: 10, lastDate: PREV, ...o });
// 行情：z 成交價、y 參考價、b 買價、v 成交量
const Q = (z, y, o = {}) => ({ z: String(z), y: y == null ? '-' : String(y), b: '', v: '100', u: y == null ? '-' : String(y * 1.1), w: y == null ? '-' : String(y * 0.9), ...o });
const NEAR = '波段・接近停損線', SELL = '波段・預估收盤跌破停損', EXP = '波段・今天滿 60 天', CHK = '波段・請先核對，再決定', BATCH = '波段・行情抓不到';

(async () => {
  const src = fs.readFileSync(FILE, 'utf8') + '\nexport { swingIntraday, swingApi, swingReport, swingMorning };';
  const W = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  const log = console.log, realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, Math.min(ms, 1), ...a);     // 程式裡「等 1 秒再寫」不用真的等
  let n = 0, bad = 0;
  const env0 = (swing, kv = { swing }) => ({ kv: Object.defineProperty(kv, 'beat', { get: () => ({ at: Date.now() - 60000 }), set() {}, enumerable: true, configurable: true }),      // 排程正常：假時鐘的一分鐘前剛跑過
     BOT_TOKEN: 'x', CHAT_ID: '1', WAR_KEY: 'k', KV: { get: async (k, t) => (k === 'ref' && !('ref' in kv) ? require('./fake.js').baseRef([]) : kv[k] == null ? null : t === 'json' ? JSON.parse(JSON.stringify(kv[k])) : typeof kv[k] === 'string' ? kv[k] : JSON.stringify(kv[k])), put: async (k, v) => { try { kv[k] = JSON.parse(v); } catch (e) { kv[k] = v; } } } });
  // seq = [[日期, 時間, 行情（null = 這檔沒資料）, 其他設定]]，每個時間點連跑兩分鐘，檢查會不會重複
  async function run(pos, seq, o = {}) {
    const env = env0({ positions: [].concat(pos) }, { swing: { positions: [].concat(pos) }, ...o.kv }), sent = [];
    let fail = o.fail || 0;
    for (const [d, hm, q, m = {}] of seq) for (let i = 0; i < 2; i++) {
      const now = Date.parse(`${d}T${hm}:00+08:00`) + i * 60000;
      globalThis.fetch = async (u, opt) => {
        if (String(u).includes('telegram')) { if (fail-- > 0) return new Response('{}', { status: 400 }); sent.push(JSON.parse(opt.body).text); return new Response('{}'); }
        if (m.down) throw new Error('連不上');
        const t = String(m.holiday ? now - 86400000 : now), rows = m.empty ? [] : [{ c: 't00', z: '1', tlong: t }];
        if (q && !m.empty) for (const p of [].concat(pos)) rows.push({ c: p.code, tlong: t, ...q });
        return new Response(JSON.stringify({ msgArray: rows }));
      };
      console.log = () => {};
      const real = Date.now; Date.now = () => now;
      try { await W.swingIntraday(env, now); } catch (e) { sent.push('【錯誤】' + e.message); } finally { console.log = log; Date.now = real; }
    }
    return sent;
  }
  const title = a => a.map(x => x.match(/【(.*?)】/)[1]).join('＋') || '無';
  async function t(name, pos, seq, want, o = {}) {
    const a = await run(pos, seq, o), txt = a.join('\n');
    const ok = title(a) === want && !(want.includes(CHK) && /777/.test(a.filter(x => x.includes(CHK)).join())) && (o.has || []).every(x => txt.includes(x)) && !(o.not || []).some(x => txt.includes(x));
    n++; if (!ok) bad++;
    log(ok ? '✓' : '✗', name, ok ? '' : `\n   應該：${want}\n   實際：${title(a)}\n${txt}`);
  }
  const day = q => [[D, '10:00', q], [D, '13:21', q]];

  log('── 減資、分割、換股');
  await t('1 拆 4，掃描已標記', P({ last: 400, stop: 360, err: H, chk: 'split', ...OLD }), day(Q(101, 100)), CHK + '＋' + CHK);
  await t('1 拆 4，舊版掃描只有文字', P({ last: 400, stop: 360, err: H, ...OLD }), day(Q(101, 100)), CHK + '＋' + CHK);
  await t('2 拆 3，沒有任何標記', P({ last: 300, stop: 270 }), day(Q(200, 200)), CHK + '＋' + CHK);
  await t('減資，參考價變高', P({ last: 90, stop: 84 }), day(Q(110, 120)), CHK);
  await t('小幅減資，參考價只高 5%', P({ last: 100, stop: 90 }), day(Q(104, 105)), CHK);
  await t('昨天掃描發現價格接不起來', P({ last: 100, stop: 90, err: '股價從 100 變成 66.67', chk: 'jump' }), day(Q(66.7, 66.7)), CHK + '＋' + CHK);
  await t('看不懂的新代號也先核對', P({ last: 100, stop: 90, chk: 'xyz' }), day(Q(100, 100)), CHK);
  await t('風險 85 → 92 → 85：中間降下來不多報', P({ last: 100, stop: 90, err: H, chk: 'split' }), [[D, '10:00', Q(85, 100)], [D, '11:00', Q(92, 100)], [D, '13:21', Q(85, 100)]], CHK + '＋' + CHK);
  await t('隔天還沒解決，再提醒一次', P({ last: 90, stop: 84, err: H, chk: 'split', ...OLD }), [[D, '10:00', Q(110, 120)], ['2026-12-23', '10:00', Q(110, 110)]], CHK + '＋' + CHK);
  await t('分割＋沒有停損線：兩個原因都寫', P({ last: 400, stop: null, err: H, chk: 'split', ...OLD }), day(Q(101, 100)), CHK, { has: [H, '沒有停損線'] });
  await t('分割＋第 60 天：不直接叫賣', P({ last: 400, stop: 360, days: 59, err: H, chk: 'split' }), day(Q(101, 100)), CHK + '＋' + CHK, { has: ['可能已滿 60 天'] });

  log('── 停牌日不算進 60 天');
  await t('59 天、今天沒行情：不叫賣，只報一則', P({ last: 100, stop: 90, days: 59 }), [[D, '13:15', null], [D, '13:21', null]], CHK, { has: ['先不算一天'], not: ['天數已滿'] });
  await t('59 天、第一次檢查就是 13:21', P({ last: 100, stop: 90, days: 59 }), [[D, '13:21', null]], CHK);
  await t('59 天、只有買價沒成交', P({ last: 100, stop: 90, days: 59 }), [[D, '13:21', Q('-', 100, { b: '100_', v: '-' })]], CHK, { has: ['今天就是第 60 天'], not: ['掛零股'] });
  await t('59 天、今天有成交：滿 60 天', P({ last: 100, stop: 80, days: 59 }), day(Q(100, 100)), EXP);
  await t('58 天、今天有成交：還沒滿', P({ last: 100, stop: 80, days: 58 }), day(Q(100, 100)), '無');

  log('── 缺資料');
  await t('沒有停損線、有價格：不能安靜跳過', P({ last: 100, stop: null }), day(Q(92, 100)), CHK, { has: ['沒有停損線'] });
  await t('今天剛新增、還沒算停損線：不吵', P({ last: 100, stop: null, adj: undefined, lastDate: D }), day(Q(100, 100)), '無');
  await t('查不到參考價又低於停損線', P({ last: 100, stop: 90 }), day(Q(66.67, null)), CHK + '＋' + CHK, { has: ['查不到參考價', '可能是真的跌破'] });
  await t('查不到參考價但離停損線很遠：不吵', P({ last: 100, stop: 80 }), day(Q(100, null)), '無');
  await t('只有買價、低於停損線', P({ last: 100, stop: 90 }), day(Q('-', 100, { b: '89_', v: '-' })), CHK + '＋' + CHK, { has: ['還沒看到成交'] });
  await t('放假後第一天、參考價有變', P({ last: 100, stop: 95, lastDate: '2026-12-18' }), day(Q(94, 95)), CHK + '＋' + CHK, { has: ['除權息'] });
  await t('放假後第一天、參考價沒變、確定昨天休市：照常', P({ last: 100, stop: 95, lastDate: '2026-12-18' }), day(Q(94, 100)), NEAR + '＋' + SELL, { kv: { ref: null, prevDay: { day: D, prev: '2026-12-18' } } });
  await t('同樣情況、不能確定上一個交易日：先核對', P({ last: 100, stop: 95, lastDate: '2026-12-18' }), day(Q(94, 100)), CHK + '＋' + CHK, { has: ['上一個交易日'] });
  await t('整天沒行情，只有這檔', P({ last: 100, stop: 90 }), day(null), CHK);
  await t('整批行情抓不到：兩檔只報一則', [P({ last: 100, stop: 90 }), P({ id: 'b', code: '8888', last: 50, stop: 45 })], [[D, '10:00', null, { down: 1 }], [D, '13:26', null, { down: 1 }]], BATCH);
  await t('休市日、就算已滿 60 天也不吵', P({ last: 100, stop: 90, days: 60 }), [[D, '10:00', Q(80, 100), { holiday: 1 }], [D, '13:21', Q(80, 100), { holiday: 1 }]], '無');

  log('── 原本正常的提醒要照舊');
  await t('一般跌破', P({ last: 100, stop: 90 }), day(Q(89, 99)), NEAR + '＋' + SELL, { has: ['777'] });
  await t('一般接近', P({ last: 100, stop: 95 }), day(Q(96, 100)), NEAR);
  await t('一般沒事', P({ last: 100, stop: 80 }), day(Q(100, 100)), '無');
  await t('跌停真跌破', P({ last: 100, stop: 95 }), day(Q(90, 100)), NEAR + '＋' + SELL);
  await t('除息沒跌破', P({ last: 100, stop: 93 }), day(Q(94, 95)), '無');
  await t('除息後真的跌破', P({ last: 100, stop: 93 }), day(Q(87, 95)), NEAR + '＋' + SELL, { has: ['已從 93 換算'] });
  await t('13:21 剛好沒成交、只有買價：先等，不叫賣', P({ last: 100, stop: 90 }), day(Q('-', 100, { b: '89_' })), NEAR);
  await t('13:26 還是只有買價：請先核對，不叫賣', P({ last: 100, stop: 90 }), [[D, '13:26', Q('-', 100, { b: '89_' })]], CHK, { has: ['別人掛的買價'] });
  await t('跌破＋滿 60 天：合成一則', P({ last: 100, stop: 90, days: 59 }), [[D, '13:21', Q(89, 100)]], SELL, { has: ['也滿 60 天'] });
  await t('新買進還沒掃描，跌破', P({ last: 100, stop: 95, adj: undefined, err: '還沒有買進日之後的日線' }), day(Q(93, 100)), CHK + '＋' + CHK, { has: ['還沒有收盤掃描過'] });
  await t('今天才買、還沒掃描，跌破：照常', P({ last: 100, stop: 95, adj: undefined, date: D, lastDate: D }), day(Q(93, 100)), NEAR + '＋' + SELL);
  await t('核對通過後，隔天真的跌破照常叫賣', P({ last: 100, stop: 90, sf: 4 }), day(Q(89, 100)), NEAR + '＋' + SELL, { has: ['股數請看券商 App'], not: ['777'] });
  await t('推播失敗，下一分鐘補送一次', P({ last: 90, stop: 84, err: H, chk: 'split', ...OLD }), [[D, '10:00', Q(110, 120)]], CHK, { fail: 1 });
  await t('輕的沒送出、風險先變高：只送最新的', P({ last: 100, stop: 90, err: H, chk: 'split' }), [[D, '10:00', Q(95, 100)], [D, '10:05', Q(85, 100)]], CHK, { fail: 2, has: ['🟠'] });

  log('── 收盤推播、早上推播、交易紀錄');
  const ok = (name, c, x) => { n++; if (!c) bad++; log(c ? '✓' : '✗', name, c ? '' : JSON.stringify(x)); };
  const scan = (positions, date = D) => ({ date, made: date + 'T06:50:00.000Z', buyOk: false, cands: [], market: { close: 30000, upper: 31000, lower: 29000 }, positions });
  const post = async (env, route, body) => { if (/^ingest/.test(route)) body = require('./fake.js').fullScan(body, env.kv.swing.positions); const r = new Request('https://x/swing/' + route, { method: 'POST', headers: { 'X-Key': 'k' }, body: JSON.stringify(body) }); return (await W.swingApi(r, new URL(r.url), env, {})).json(); };
  const cap = [];
  globalThis.fetch = async (u, opt) => { if (String(u).includes('telegram')) { cap.push(JSON.parse(opt.body).text); return new Response('{}'); } throw new Error('不連網路'); };
  const up = o => ({ id: 'a', code: '9999', A: 4, adj: 1, sf: 1, hiClose: 100, stop: 90, initStop: 90, last: 100, lastDate: D, days: 11, skip: 0, expire: false, expireTomorrow: false, pnlPct: 0, ...o });

  const RealNow = Date.now; Date.now = () => Date.parse(D + 'T15:00:00+08:00');     // 報告過期就不送，所以用掃描當天的時間
  let env = env0({ closed: [], positions: [P({ last: 89, stop: 90, broke: true })] });
  await post(env, 'ingest', scan([{ id: 'a', chk: 'split', err: H }]));
  ok('昨天跌破、今天變成停牌：移到先核對，不在要賣名單，跌破紀錄留著', /先核對/.test(cap[0]) && !/明天要賣/.test(cap[0]) && /12\/21 收 89 曾跌破/.test(cap[0]) && !/777/.test(cap[0]), cap[0]);
  await post(env, 'ingest?force=1', scan([up()]));
  ok('換算成功後解除先核對', !/先核對/.test(cap[1]) && env.kv.swing.positions[0].chk === undefined, cap[1]);
  env = env0({ closed: [], positions: [P({ last: 100, stop: 90 })] });
  await post(env, 'ingest', scan([]));
  ok('掃描漏了這檔：標成先核對', env.kv.swing.positions[0].chk === 'stale' && /沒有更新到這檔/.test(cap[2]), cap[2]);
  env = env0({ closed: [], positions: [P({ last: 100, stop: 90 })] });
  const old = up({ days: 12 }); delete old.sf; delete old.skip;
  await post(env, 'ingest', { ...scan([{ ...old, pv: ['2026-10-01', 100, 777, 4, '', ''].join('|') }]), fmt: 2, raw: true });
  ok('少欄位的舊版掃描：不寫進持倉，標成先核對，原本的數字不動', env.kv.swing.positions[0].days === 10 && env.kv.swing.positions[0].chk === 'data', env.kv.swing);
  env = env0({ scan: scan([], PREV), closed: [], positions: [P({ last: 89, stop: 90, broke: true, chk: 'jump', err: '股價突然少了三成' })] });
  cap.length = 0; console.log = () => {};
  Date.now = () => Date.parse(D + 'T08:36:00+08:00'); await W.swingMorning(env, Date.now()); Date.now = RealNow; console.log = log;
  ok('早上推播：先核對的不叫賣', cap.length === 1 && /先核對/.test(cap[0]) && !/🔴 賣出/.test(cap[0]) && !/777/.test(cap[0]), cap);
  env = env0({ closed: [], positions: [P({ last: 400, price: 400, stop: 360, chk: 'jump', err: 'x' })] });
  await post(env, 'edit', { id: 'a', splitS: '4', splitD: D });
  ok('手動補登 1 拆 4：先記著，等掃描換算才解除', env.kv.swing.positions[0].split.s === 4 && env.kv.swing.positions[0].chk === 'jump', env.kv.swing);
  env = env0({ closed: [], positions: [P({ price: 400, A: 16, sf: 4 })] });
  await post(env, 'sell', { id: 'a', price: 110, date: D });
  ok('分割後賣出：報酬是 +9.4%，不是 −73%', Math.abs(env.kv.swing.closed[0].retPct - 9.415) < 0.02, env.kv.swing.closed);

  log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
