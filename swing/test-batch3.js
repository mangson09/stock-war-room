/*
 * 第三批測試（A2）：node swing/test-batch3.js（假資料，不連網路）
 *   Worker 14:40 主動請 GitHub 掃描、合格的條件跟實際存進去的一樣、兩個成績照平台接受的時間算、不能確認的日子不當成休市、同時寫入不會無聲遺失
 */
'use strict';
const fs = require('fs'), path = require('path');
const { D, PREV, NEXT, at, load, mk, go, caller, fullScan, P, Q } = require('./fake.js');
const S = require('../states.js'), log = console.log, DAY = 86400e3, read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

(async () => {
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 900)); };
  const sec = async (name, f) => { log('── ' + name); try { await f(); } catch (e) { ok(name + '：測試中斷', false, e.stack); } };
  const W = await load(['closeRun', 'swingKick', 'scanMiss', 'reportRetry', 'pushing', 'healScan', 'sourceState', 'editCheck', 'runsView', 'ordersWatch', 'runCheck', 'swingIntraday', 'daysText', 'swingMorning']), call = caller(W);
  // 假 GitHub：gh = 依序的回覆（狀態碼或 'x' 連不上）；open = Yahoo 有沒有今天的資料；t00 = 證交所加權指數停在哪一天
  const env = (kv = {}, o = {}) => {
    const X = mk({ swing: { positions: [P()], closed: [], rev: 'r' }, ...kv }, { GH_TOKEN: 'g', ...o.env }); X.ask = []; const gh = [...(o.gh || [])], open = o.open === undefined ? true : o.open;
    X.up = async (u, q) => {
      if (/dispatches/.test(u)) { X.ask.push(JSON.parse(q.body)); const s = gh.length ? gh.shift() : 204; if (s === 'x') throw new Error('連不上'); return new Response(null, { status: s }); }
      if (/TWII/.test(u)) { if (open === null) return new Response('', { status: 500 }); return new Response(JSON.stringify({ chart: { result: [{ timestamp: [at('09:00', open ? X.day || D : PREV) / 1000], indicators: { quote: [{ close: [100] }] } }] } })); }
      throw new Error('不連網路');
    };
    X.rows = o.t00 === undefined ? [{ c: 't00', z: '1' }] : o.t00 === null ? [] : [{ c: 't00', z: '1', tlong: String(at('13:30', o.t00)) }];
    return X;
  };
  const tick = (E, hm, d = D) => go(E, at(hm, d), async () => { await W.closeRun(E.env, at(hm, d)); await W.swingKick(E.env, at(hm, d)); });
  const run = async (E, a, b, d = D) => { for (let t = at(a, d); t <= at(b, d); t += 60000) await go(E, t, async () => { for (const f of [W.closeRun, W.swingKick, W.reportRetry, W.editCheck]) await f(E.env, t).catch(() => {}); }); };      // 跟正式排程一樣，一項出錯不影響其他項
  const up = (o = {}) => ({ id: 'a', code: '9999', A: 4, adj: 1, sf: 1, hiClose: 105, stop: 90, initStop: 90, last: 100, lastDate: D, day: D, days: 11, skip: 0, unk: 0, zero: false, broke: (o.last || 100) < (o.stop || 90), ...((o.last || 100) < (o.stop || 90) ? { brokeOn: D } : {}), expire: false, expireTomorrow: false, pnlPct: Math.round(((o.last || 100) / 100 - 1) * 10000) / 100, ...o });
  const PV = [P().date, P().price, P().shares, P().A, '', ''].join('|'), mkt = (date = D, o = {}) => ({ tse: { n: 1000, dup: 0, bad: 0, blank: 0, date, elig: 500, lowVol: 400, lowPx: 100, odd: 0, want: 500, fetched: 495, fresh: 490, ...o.tse }, otc: { n: 800, dup: 0, bad: 0, blank: 0, date, elig: 360, lowVol: 400, lowPx: 40, odd: 0, want: 360, fetched: 358, fresh: 355, ...o.otc } });
  const body = (o = {}, date = D) => ({ v: 1, fmt: 3, date, made: `${date}T06:46:00.000Z`, buyOk: true, cands: [], nearMiss: [], hold: [], universe: { fresh: 850, want: 860, mk: mkt(date) }, market: { date, close: 30000, upper: 31000, lower: 29000, trend: 1 }, posRead: true, posN: 1, positions: [up({ lastDate: date, day: date, pv: PV })], ...o });
  const ing = (E, hm, o, d = D) => call(E, '/swing/ingest', { body: body({ made: new Date(at(hm, d) - 5000).toISOString(), ...o }, d) }, at(hm, d));
  // 觸發紀錄裡那幾天有看到開盤（補報成交、漏掃的日子要有這個依據）
  const OPEN = (...d) => ({ runs: { L: d.map(x => ({ d: x, day: 'open', ask: {} })) } });
  const rec = (E, d = D) => ((E.kv.runs || {}).L || []).find(x => x.d === d) || {};

  await sec('主要觸發', async () => {
    E = env(); await run(E, '14:30', '14:39'); ok('14:40 之前不叫', !E.ask.length);
    await run(E, '14:40', '14:46'); ok('14:40 叫一次就好，寫明是 Worker 觸發，只跑 main', E.ask.length === 1 && E.ask[0].ref === 'main' && E.ask[0].inputs.by === 'worker' && !E.sent.length, E.ask);
    await ing(E, '14:47'); await run(E, '14:47', '15:25'); ok('準時合格：不再叫、不發延遲警告，總共一則收盤整理', E.ask.length === 1 && E.sent.length === 1 && /結果：✅ 合格完成（14:47）/.test(E.sent[0]), [E.ask.length, E.sent]);
    ok('兩個時間都記下來', rec(E).ok === at('14:47') && rec(E).told === at('14:47') && rec(E).calc === at('14:47') && rec(E).kind === 'ok' && !rec(E).warn, rec(E));
    E = env({}, { gh: ['x', 500, 204] }); await run(E, '14:40', '14:49'); ok('GitHub 連不上、回 500：同一個時段最多試 3 次，叫成功就停', E.ask.length === 3 && rec(E).ask.main[1] === at('14:42'), rec(E));
    E = env({}, { gh: Array(20).fill(401) }); await run(E, '14:40', '15:25'); ok('權杖失效（401）：每個時段各 3 次就停，警告寫出原因、不帶權杖', E.ask.length === 7 && E.sent.length === 1 && /沒有成功（GitHub 回覆 HTTP 401）/.test(E.sent[0]), [E.ask.length, E.sent]);
    E = env({}, { gh: [422, 204] }); await tick(E, '14:40'); ok('GitHub 上還是舊的掃描設定（422）：改用不帶參數的叫法', E.ask.length === 2 && !E.ask[1].inputs && rec(E).ask.main[1] > 0, E.ask);
    E = env({}, { env: { GH_TOKEN: '' } }); await run(E, '14:40', '15:25'); ok('沒有設定 GH_TOKEN：不會去叫，15:10 警告寫清楚原因和手動連結', !E.ask.length && E.sent.length === 1 && /沒有設定 GH_TOKEN/.test(E.sent[0]) && /Run workflow/.test(E.sent[0]), E.sent);
    E = env(); await run(E, '14:40', '14:59'); await run(E, '15:00', '15:06'); ok('15:00 還沒有結果：再叫一次，只有一次', E.ask.length === 2, E.ask.length);
    E = env(); for (const d of ['2026-12-19', '2026-12-20']) await run(E, '14:40', '14:45', d); ok('週六、週日不叫', !E.ask.length && !E.kv.runs);
    E = env(); await tick(E, '14:40'); await tick(E, '14:40'); ok('同一分鐘跑兩次：只叫一次', E.ask.length === 1);
    E = env({}, { env: { MAINT: '維護中' } }); await go(E, at('14:40'), async () => { const L = []; await W.default.scheduled({ scheduledTime: at('14:40') }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }); ok('維護中：不叫、不寫紀錄', !E.ask.length && !E.kv.runs);
    const y = read('.github/workflows/swing-scan.yml'); ok('掃描設定：認得 by，Worker 觸發的跟排程一樣先看有沒有合格的結果；同時間只跑一個', /inputs:\n\s+by:/.test(y) && /inputs\.by == 'worker'\) && '1'/.test(y) && /concurrency: swing-scan-/.test(y) && !/cancel-in-progress/.test(y));
    ok('排程時間：UTC 06:45、07:10、07:50 就是台北 14:45、15:10、15:50，週一到週五', ['45 6', '10 7', '50 7'].every(x => y.includes(`'${x} * * 1-5'`)));
  });

  await sec('15:15 前一定有明確結果', async () => {
    E = env(); await run(E, '14:40', '15:09'); ok('15:09 還沒到：先不吵', !E.sent.length); await run(E, '15:10', '15:14');
    ok('15:10 沒有結果：發「延遲」警告，寫叫過幾次、不代表沒有要賣的', E.sent.length === 1 && /收盤結果：延遲/.test(E.sent[0]) && /已經請 GitHub 掃描 2 次/.test(E.sent[0]) && /不代表沒有要賣的/.test(E.sent[0]) && /僅供參考/.test(E.sent[0]) && rec(E).told === at('15:10') && rec(E).warn === 1, [E.sent, rec(E)]);
    await run(E, '15:15', '15:30'); ok('15:20 補跑照做，但不再重複講', E.ask.length === 3 && E.sent.length === 1, [E.ask.length, E.sent]);
    await ing(E, '15:40'); await run(E, '15:40', '15:50'); ok('之後才到：收盤整理照送，寫延遲完成；有明確結果算準時、合格完成不算準時', E.sent.length === 2 && /🕒 延遲完成（15:40，目標 15:15 前）/.test(E.sent[1]) && rec(E).ok === at('15:40') && rec(E).told === at('15:10'), [E.sent, rec(E)]);
    let q = S.runScore(E.kv.runs.L, at('16:00')); ok('兩個成績分開', q.n === 1 && q.told === 1 && q.ok === 0, q);
    E = env(); E.tg = 'fail'; await run(E, '15:10', '15:13'); E.tg = 'ok'; await run(E, '15:14', '15:16'); ok('警告第一次沒送到：15:14 再試一次，15:15 前送到', E.sent.length === 1 && rec(E).told === at('15:14'), [E.sent, rec(E)]);
    E = env(); E.tg = ['timeout', 'timeout', 'timeout']; await run(E, '15:10', '15:30'); ok('警告不知道有沒有送到：不算「有明確結果」', !rec(E).told && S.runScore(E.kv.runs.L, at('16:00')).told === 0, rec(E));
    E = env({}, { gh: Array(9).fill(500) }); E.tg = 'fail'; await run(E, '14:40', '15:30'); ok('推播整個壞掉：兩個成績都是 0，不會寫成功', S.runScore(E.kv.runs.L, at('16:00')).told === 0 && !rec(E).told, rec(E));
    E = env(); E.tg = 'fail'; await ing(E, '14:47'); await run(E, '14:47', '14:49'); ok('合格但推播失敗：算好有記、送達沒記，不算準時合格', rec(E).calc === at('14:47') && !rec(E).ok && !rec(E).told, rec(E)); E.tg = 'ok'; await run(E, '14:50', '15:14'); ok('補送成功：記送到的時間，沒有多發延遲警告', rec(E).told > at('14:47') && E.sent.length === 1 && !/延遲】/.test(E.sent[0]), [E.sent, rec(E)]);
    E = env(); E.kv.swing = 'x{'; await run(E, '14:40', '15:20'); ok('持倉資料讀不到：不叫掃描，警告講是資料的問題，也不動原本的資料', E.ask.filter(Boolean).length <= 1 && E.sent.length === 1 && /讀不出來/.test(E.sent[0]) && E.kv.swing === 'x{', [E.ask.length, E.sent]);
  });

  await sec('休市和不能確認', async () => {
    E = env({}, { open: false, t00: PREV }); await run(E, '14:40', '15:14'); ok('兩個來源都停在昨天：只是不能確認，照樣警告，也照樣算進分母', E.sent.length === 1 && /不能確定今天有沒有開盤/.test(E.sent[0]) && /確認休市/.test(E.sent[0]) && rec(E).day === 'unk' && S.runScore(E.kv.runs.L, at('16:00')).unk === 1 && S.runScore(E.kv.runs.L, at('16:00')).n === 1, [E.sent, rec(E)]);
    E = env({}, { open: false, t00: null }); await run(E, '15:10', '15:14'); ok('有一個來源查不到：不能當成休市，照樣警告並寫不能確認', E.sent.length === 1 && /不能確定今天有沒有開盤/.test(E.sent[0]) && rec(E).day === 'unk', [E.sent, rec(E)]);
    E = env({}, { open: null, t00: PREV }); await run(E, '15:10', '15:14'); ok('另一個來源查不到：一樣', E.sent.length === 1 && rec(E).day === 'unk', [E.sent, rec(E)]);
    E = env({}, { open: false, t00: D }); await run(E, '15:10', '15:14'); ok('Yahoo 停在昨天、證交所有今天：是開盤日，照警告', E.sent.length === 1 && !/休市/.test(E.sent[0]), E.sent);
    E = env({}, { open: false, t00: PREV }); await run(E, '15:10', '15:14'); await ing(E, '15:40'); await run(E, '15:40', '15:45'); ok('不能確認之後結果來了：改成有開盤，算沒有準時，原本的警告紀錄留著', rec(E).day === 'open' && rec(E).warn === 1 && rec(E).told === at('15:10') && S.runScore(E.kv.runs.L, at('16:00')).n === 1 && S.runScore(E.kv.runs.L, at('16:00')).ok === 0, rec(E));
  });

  await sec('缺資料、只留一份有效結果', async () => {
    const miss = async (o, hm = '14:47') => { E = env(/"halt"/.test(JSON.stringify(o.positions || '')) ? { halts: { day: D, tse: ['9999'] } } : {}); await ing(E, hm, o); return (E.kv.swing.scan.miss || []).join(); };
    ok('合格：沒有缺', await miss({}) === '' && E.kv.swing.scan.okAt === at('14:47'));
    ok('缺市場', await miss({ partial: ['上櫃'] }) === '名單不完整' && !E.kv.swing.scan.okAt); ok('讀不到持倉', /讀不到持倉/.test(await miss({ posRead: false })));
    ok('有持倉沒算出來', /1 檔持倉沒有算出來/.test(await miss({ positions: [] })) && /1 檔/.test(await miss({ positions: [{ id: 'a', code: '9999', chk: 'data', err: 'x', day: D, pv: PV }] })));
    ok('證交所有公告日期的停牌：不算缺資料', await miss({ positions: [{ id: 'a', code: '9999', chk: 'halt', err: 'x', halts: [D], day: D, pv: PV }] }) === ''); ok('沒有完整度紀錄：不能當成合格', /沒有完整度紀錄/.test(await miss({ universe: {} })));
    ok('13:40 就手動跑：收盤價可能還沒定，不算合格', /收盤價可能還沒定/.test(await miss({}, '13:40'))); await run(E, '14:40', '14:41'); ok('而且 14:40 照樣再掃一次', E.ask.length === 1);
    E = env(); await run(E, '14:40', '14:45'); await ing(E, '14:46', { partial: ['上櫃'] }); await run(E, '14:46', '15:01'); ok('14:46 缺資料：15:00 再掃一次', E.ask.length === 2 && rec(E).miss >= 1, [E.ask, rec(E)]);
    await run(E, '15:02', '15:14'); ok('已經講過缺資料：不另外發延遲警告，算有明確結果、不算合格', E.sent.length === 1 && /⚠️ 缺資料/.test(E.sent[0]) && rec(E).told === at('14:46') && !rec(E).ok, [E.sent, rec(E)]);
    r = await ing(E, '15:05', {}); ok('補齊了：送一則更正，請以這份為準', r.j.sent && E.sent.length === 2 && /^🔄 更正：前一則缺資料/.test(E.sent[1]), [r.j, E.sent]);
    r = await ing(E, '15:06', {}); const r2 = await ing(E, '15:07', { partial: ['x'] }); ok('之後備援又送來：合格的不重複推播，缺資料的不收', r.status === 200 && r2.status === 409 && r2.j.kept && E.sent.length === 2 && !E.kv.swing.scan.partial, [r.j, r2.j, E.sent.length]);
    E = env(); await ing(E, '14:46', { partial: ['上櫃'] }); E.tg = 'fail'; await ing(E, '15:05'); E.tg = 'ok'; await run(E, '15:06', '15:20'); ok('更正沒送成功：自動補送一次', E.sent.length === 2 && /更正/.test(E.sent[1]), E.sent);
    E = env(); E.tg = 'fail'; await ing(E, '14:46', { partial: ['上櫃'] }); await ing(E, '14:50'); E.tg = 'ok'; await run(E, '14:51', '15:20'); ok('缺資料那則根本沒送出去：只送合格的那一份，不寫更正', E.sent.length === 1 && !/更正/.test(E.sent[0]) && /✅ 合格完成/.test(E.sent[0]), E.sent);
    E = env(); for (const hm of ['14:46', '14:46', '14:47']) await ing(E, hm); ok('主要、備援、手動接連送來同樣的結果：只推播一次、第一次的時間不變', E.sent.length === 1 && E.kv.swing.scan.okAt === at('14:46'), [E.sent.length, E.kv.swing.scan.okAt]);
    E = env(); await ing(E, '14:46', { made: new Date(at('14:45')).toISOString() }); r = await ing(E, '14:50', { made: new Date(at('14:41')).toISOString() }); ok('比較早算好、比較晚到的：不收', r.status === 409 && r.j.stale, r.j);
    E = env(); await ing(E, '14:47', { positions: [up({ last: 80 })] }); ok('確定的跌破照樣寫在合格的報告裡', /要賣/.test(E.sent[0]) && /停損線 90/.test(E.sent[0]), E.sent);
  });

  await sec('連續 10 個開盤日的成績', async () => {
    const wk = []; for (let t = at('12:00', '2026-12-07'); wk.length < 11; t += DAY) if (new Date(t).getUTCDay() % 6) wk.push(new Date(t).toISOString().slice(0, 10));
    E = env({ mkt: null }); E.kv.swing.positions = []; const none = { positions: [], posN: 0 };
    for (const [i, d] of wk.entries()) { E.day = d; E.kv.beat = { at: at('14:39', d) };
      const hol = i === 3; if (hol) E.rows = [{ c: 't00', z: '1', tlong: String(at('13:30', '2026-12-01')) }]; else E.rows = [{ c: 't00', z: '1' }]; const up0 = E.up; if (hol) E.up = async (u, q) => (/TWII/.test(u) ? new Response(JSON.stringify({ chart: { result: [{ timestamp: [at('09:00', '2026-12-01') / 1000], indicators: { quote: [{ close: [100] }] } }] } })) : up0(u, q));
      await run(E, '14:40', '14:46', d); if (!hol && i !== 5 && i !== 7) await ing(E, '14:47', none, d); await run(E, '14:47', '15:19', d); if (i === 5) await ing(E, '16:10', none, d); await run(E, '16:10', '16:15', d); E.up = up0; }
    const now = at('16:20', wk[10]); let q = S.runScore(E.kv.runs.L, now);
    ok('11 個平日、1 天兩個來源都停、1 天很晚、1 天沒來：分母是最近 10 個平日，不能確認的那天也在裡面', q.n === 10 && q.open === 9 && q.unk === 1 && q.gap === 0 && q.told === 10 && q.ok === 7 && q.days.find(x => x.d === wk[3]).st === 'unk', [q, E.kv.runs.L]);
    r = await call(E, '/swing/closed', { body: { date: wk[3] } }, now); q = S.runScore(r.j.runs, now); ok('你人工確認那天休市：才不算，往前補一天，還是 10 天', q.n === 10 && q.open === 10 && q.unk === 0 && q.ok === 8 && q.told === 10, [q, r.j.error]);
    const cut = S.runScore(E.kv.runs.L.filter((x, i) => i !== 6), now); ok('中間有一天 Worker 停掉、沒有紀錄：列成缺口、留在分母，不會當成成功', cut.gap === 1 && cut.n === 10 && cut.days.find(x => x.d === wk[6]).st === 'gap' && cut.told === 9, cut);
    ok('今天 15:15 之前還不算進成績', S.runScore(E.kv.runs.L, at('15:00', wk[10])).days[0].d === wk[9]); ok('只留 30 天', E.kv.runs.L.length <= 30);
  });

  await sec('54-B3-1 合格 = 真的讀到、真的算好、真的存進去', async () => {
    const one = async o => { E = env(); r = await ing(E, '14:47', o); const c = E.kv.swing.scan || { miss: ['沒有存：' + r.j.error] }; return { miss: (c.miss || []).join(), okAt: c.okAt, copy: E.kv['ok:' + D], p: E.kv.swing.positions[0] }; };
    const w1 = { universe: { want: 1 } }; let x;
    const no = async (name, o, re) => { x = await one(o); ok(name, !x.okAt && !x.copy && re.test(x.miss), x); };
    await no('54 的例子（甲）：沒寫有沒有讀到持倉、持倉是空的、只有 want 1', { ...w1, posRead: undefined, positions: [] }, /沒有完整度紀錄.*讀不到持倉/);
    await no('54 的例子（乙）：日期對，但停損、收盤、天數都是 0', { positions: [up({ stop: 0, last: 0, days: 0, pv: PV })] }, /1 檔持倉沒有算出來/);
    await no('54 的例子（丙）：只有不明錯誤、沒有日期', { positions: [{ id: 'a', code: '9999', err: 'unknown', chk: 'stale' }] }, /1 檔持倉沒有算出來/);
    await no('沒帶持倉版本', { positions: [up({ pv: undefined })] }, /1 檔持倉沒有算出來/); await no('持倉版本不一樣（途中改過）', { positions: [up({ pv: 'x' })] }, /1 檔/);
    for (const [k, v] of [['stop', NaN], ['stop', '90'], ['hiClose', null], ['adj', 0], ['initStop', undefined], ['days', 1.5], ['unk', -1], ['broke', undefined], ['expire', 'no'], ['pnlPct', null]]) await no(`持倉的 ${k} 不合理（${v}）`, { raw: true, positions: [up({ pv: PV, [k]: v })] }, /1 檔|沒有存/);
    await no('持倉的日期是前一天', { positions: [up({ pv: PV, lastDate: PREV })] }, /1 檔/);
    await no('同一檔送兩次', { positions: [up({ pv: PV }), up({ pv: PV })] }, /不一樣|1 檔/); await no('多出一檔現在沒有的', { positions: [up({ pv: PV }), up({ pv: PV, id: 'zz' })] }, /不一樣/);
    await no('少送一檔', { positions: [], posN: 1 }, /不一樣.*1 檔/); await no('舊版掃描沒有寫 Worker 給了幾筆', { posN: undefined }, /讀不到持倉/); await no('posRead 不是明確的 true', { posRead: 'yes' }, /讀不到持倉/);
    await no('寫停牌，但沒有當天的公告日期', { positions: [{ id: 'a', code: '9999', chk: 'halt', err: 'x', day: D, pv: PV, halts: [PREV] }] }, /1 檔/); await no('價格突然跳動、沒有事件紀錄', { positions: [{ id: 'a', code: '9999', chk: 'jump', err: 'x', day: D, pv: PV }] }, /1 檔/);
    x = await one({ positions: [{ id: 'a', code: '9999', chk: 'split', err: '減資停牌中', ev: D, evl: PREV, evs: 0.8, day: D, pv: PV }] }); ok('正例：有事件紀錄的減資分割停牌，算已經確定、這檔標先核對', x.okAt && x.p.chk === 'split', x);
    E = env(); E.kv.swing.positions = []; await ing(E, '14:47', { positions: [], posN: 0 }); ok('正例：Worker 明確說 0 筆持倉，空的可以合格', E.kv.swing.scan.okAt === at('14:47'), E.kv.swing.scan);
    for (const [name, m, o] of [['上市清單是昨天的', { tse: { date: PREV } }], ['上櫃只抓到 94.9%', { otc: { want: 1000, fetched: 949, fresh: 949 } }], ['上市少一半，上櫃很完整', { tse: { n: 500 } }], ['上櫃清單重複', { otc: { dup: 3 } }], ['檔數是文字', { tse: { want: '500' } }]]) await no('Worker 自己再算一次：' + name, { universe: { want: 860, mk: mkt(D, m) } }, /名單不完整/);
    await no('大盤日期不一樣', { market: { date: PREV, close: 30000, trend: 1 } }, /大盤的日期/); await no('大盤沒有收盤價', { market: { date: D, trend: 1, close: 0 } }, /大盤/);
    E = env(); r = await ing(E, '14:47', {}, NEXT); E = env(); r = await call(E, '/swing/ingest', { body: body({ made: new Date(at('14:46')).toISOString() }, NEXT) }, at('14:47')); ok('日期寫明天的：不合格', !((E.kv.swing.scan || {}).okAt), E.kv.swing.scan);
    r = await call(E, '/swing/ingest', { body: body({ made: new Date(at('15:30')).toISOString() }) }, at('14:47')); ok('製作時間在未來：不收', r.status === 400, r.j);
    E = env(); E.putFail = k => k === 'swing'; r = await ing(E, '14:47').catch(e => ({ status: 'throw', e: e.message })); ok('持倉寫不進去：沒有合格紀錄、沒有保護副本、沒有推播', !E.kv.swing.scan && !E.kv['ok:' + D] && !E.sent.length && r.status !== 200, [r, E.kv]);
    E = env(); await ing(E, '14:47'); ok('正例：合格的那一版，停損線真的寫進持倉', E.kv.swing.scan.okAt && E.kv.swing.positions[0].lastDate === D && E.kv.swing.positions[0].days === 11 && E.kv['ok:' + D].rid === E.kv.swing.scan.rid, E.kv.swing);
    ok('外面送來的 okAt、rid 都不採用', await (async () => { E = env(); await ing(E, '14:47', { partial: ['x'], okAt: 1, rid: 'z', miss: [] }); const c = E.kv.swing.scan; return !c.okAt && c.rid !== 'z' && c.miss.length > 0; })(), E.kv.swing.scan);
  });

  await sec('56-B3-1 先檢查完才寫、事件要屬於這一檔', async () => {
    const one = async (u, p = {}, kv = {}) => { E = env({ swing: { positions: [P(p)], closed: [], rev: 'r' }, ...kv }); const was = JSON.parse(JSON.stringify(E.kv.swing.positions[0])), pv = [was.date, was.price, was.shares, was.A, '', was.rs || ''].join('|'); r = await ing(E, '14:47', { raw: 'log', positions: [].concat(u).map(x => ({ ...x, pv })) }); return { was, p: E.kv.swing.positions[0], c: E.kv.swing.scan, t: E.sent.join() }; };
    // 除了 chk、err，其他欄位要跟原本一模一樣；沒有合格、沒有保護副本、沒有叫賣
    const kept = x => { const { chk, err, ...a } = x.p, { chk: c0, err: e0, ...b } = x.was; return JSON.stringify(a) === JSON.stringify(b) && !!chk && !x.c.okAt && !E.kv['ok:' + D] && /1 檔持倉沒有算出來/.test(x.c.miss.join()) && !/要賣・全部賣|持有滿 60 天/.test(x.t); };
    let x = await one(up({ skip: -1, days: 11, expire: true })); ok('56 的反例：skip −1、第 11 天卻寫滿 60 天 → 原本的持倉不動、標待核、不叫賣', kept(x) && x.p.skip === undefined && !x.p.expire && x.p.days === 10, x);
    const B = [['滿 60 天、卻沒寫到期', { days: 60 }], ['59 天、沒寫下次到期', { days: 59 }], ['第 11 天寫下次到期', { expireTomorrow: true }], ['沒跌破寫跌破', { broke: true, brokeOn: D }], ['跌破寫沒跌破', { last: 85, broke: false, brokeOn: undefined }], ['跌破日在買進之前', { last: 85, brokeOn: '2026-09-01' }], ['跌破日在未來', { last: 85, brokeOn: NEXT }], ['跌破沒寫日期', { last: 85, brokeOn: undefined }], ['沒跌破卻有跌破日', { brokeOn: D }],
      ['天數比日曆還多', { days: 500, expire: true }], ['天數加不算的比日曆還多', { days: 50, skip: 60 }], ['停損線低於最初停損', { stop: 80 }], ['收盤價高於最高收盤', { last: 120 }], ['換算比例離譜', { adj: 1000 }], ['沒寫零成交', { zero: undefined }], ['零成交是文字', { zero: 'no' }], ['代號是別檔', { code: '8888' }], ['欄位日期是昨天', { day: PREV }], ['停牌日在買進之前', { halts: ['2026-01-05'] }], ['停牌日是週末', { halts: ['2026-12-19'] }], ['停牌日重複', { halts: [PREV, PREV] }], ['股數比例是 0', { sf: 0 }], ['ATR 不是數字', { A: 'x' }]], fail = [];
    for (const [k, o] of B) { x = await one(up(o)); if (!kept(x)) fail.push([k, x.p, x.c.miss]); } ok(`${B.length} 種自相矛盾或少欄位的資料：全部不寫、待核、不叫賣`, !fail.length, fail);
    x = await one(up({ days: 60, expire: false }), { broke: true, brokeOn: PREV, chk: 'jump', err: '股價突然少了三成' }); ok('原本就有的警告：不會被換掉或清掉', x.p.chk === 'jump' && x.p.err === '股價突然少了三成' && x.p.broke === true, x);
    x = await one([up(), up({ stop: 95 })]); ok('同一筆送兩次、內容不同：兩份都不採用', kept(x), x);
    for (const [k, o, p] of [['一般', {}], ['跌破', { last: 85 }], ['滿 60 天', { days: 60, expire: true }, { days: 59 }], ['第 59 天', { days: 59, expireTomorrow: true }, { days: 58 }], ['零成交、以前跌破還沒處理', { zero: true, last: 85, days: 10, skip: 1, broke: true, brokeOn: PREV, pnlPct: -15 }, { last: 85, broke: true, brokeOn: PREV, pnlPct: -15 }], ['當天買進', { days: 1 }, { date: D, lastDate: D, days: 1 }], ['除權息後比例 0.95', { adj: 0.95, stop: 90, initStop: 85.5 }]]) { x = await one(up(o), p); ok(`正例：${k}，照常寫入、算合格`, x.c.okAt > 0 && !x.p.chk && x.p.days === up(o).days, x); }
    // 停牌、減資分割的證據
    const ev = (o, p, kv) => one({ id: 'a', code: '9999', day: D, chk: 'split', err: '減資停牌中', ev: '2026-12-17', evl: '2026-12-16', evs: 0.8, ...o }, { lastDate: '2026-12-16', ...p }, kv), hl = (o, p, kv) => one({ id: 'a', code: '9999', day: D, chk: 'halt', err: '停牌', halts: [PREV, D], ...o }, { lastDate: '2026-12-18', halts: [PREV], ...p }, { halts: { day: D, tse: ['9999'] }, ...kv });      // 昨天那次停牌以前驗過；今天這次要有 Worker 自己抓的名單
    x = await ev({ ev: '2000-01-01', err: 'test', evl: undefined, evs: undefined }); ok('56 的反例：事件日期寫 2000 年：不算合格', !x.c.okAt && /1 檔/.test(x.c.miss.join()) && !!x.p.chk, x);
    const E1 = [['事件在買進之前', { ev: '2026-09-30', evl: '2026-09-29' }], ['事件比最後成交早', { evl: '2026-12-18' }], ['事件在未來', { ev: NEXT }], ['停太久（超過 31 天）', { ev: '2026-11-10', evl: '2026-11-09' }], ['沒有換算比例', { evs: undefined }], ['比例是 1', { evs: 1 }], ['沒有最後成交日', { evl: '' }], ['別檔的事件', { code: '8888' }], ['昨天的資料', { day: PREV }]], f1 = []; for (const [k, o] of E1) { x = await ev(o); if (x.c.okAt || !x.p.chk) f1.push(k); } ok('減資分割的證據有任何一項不對：都不算合格', !f1.length, f1);
    x = await ev({}); ok('正例：買進之後、最近停牌的減資：算合格，這檔標先核對', x.c.okAt > 0 && x.p.chk === 'split', x);
    x = await hl({}); ok('正例：官方停牌、Worker 自己的名單也有', x.c.okAt > 0 && x.p.chk === 'halt' && x.p.halts.join() === [PREV, D].join(), x);
    const H1 = [['Worker 自己的名單說沒有停牌', {}, {}, { halts: { day: D, tse: ['1111'] } }], ['上櫃沒有官方來源', {}, { mkt: 'otc' }], ['停牌日在買進之前', { halts: ['2026-09-01', D] }], ['Worker 沒抓到今天的名單', {}, {}, { halts: { day: PREV, tse: ['9999'] } }], ['昨天那次沒有驗過', {}, { halts: undefined }], ['今天已經有成交', {}, { lastDate: D }], ['沒有今天', { halts: [PREV] }], ['停牌日是週末', { halts: ['2026-12-19', D] }], ['未來', { halts: [D, NEXT] }]], f2 = []; for (const [k, ...a] of H1) { x = await hl(...a); if (x.c.okAt || !x.p.chk || JSON.stringify(x.p.halts) !== JSON.stringify(x.was.halts)) f2.push([k, x.p]); } ok('停牌的證據不對：都不算合格，沒有證據的日期一筆都不存', !f2.length, f2);
  });

  await sec('58-B3-1、B3-2 跟原本的持倉對得起來才寫', async () => {
    const pvOf = p => [p.date, p.price, p.shares, p.A ?? '', p.split ? p.split.d + ':' + p.split.s : '', p.rs || ''].join('|');
    // 一律 raw：不補欄位、不修資料，照 58 號檔的原始資料送
    const one = async (u, p = {}, kv = {}, o = {}) => { E = env({ swing: { positions: [P(p)], closed: [], rev: 'r' }, ...kv }); const was = JSON.parse(JSON.stringify(E.kv.swing.positions[0])); r = await ing(E, '14:47', { raw: 'log', positions: [{ pv: pvOf(was), ...u }], ...o }); return { was, p: E.kv.swing.positions[0], c: E.kv.swing.scan, t: E.sent.join('\n') }; };
    const act = t => /要賣|全部賣|🔴/.test(t), zero = o => up({ zero: true, days: 10, skip: 1, ...o });
    // 除了 chk、err 一個字都不能動；沒有合格、沒有保護副本、推播沒有動作字樣、網頁也不算合格
    const kept = async x => { const { chk, err, ...a } = x.p, { chk: c0, err: e0, ...b } = x.was; const st = await call(E, '/swing/state', {}, at('14:48')); return JSON.stringify(a) === JSON.stringify(b) && !!chk && !x.c.okAt && !st.j.okNow && !E.kv['ok:' + D] && /1 檔持倉沒有算出來/.test(x.c.miss.join()) && !act(x.t) && /先核對/.test(x.t); };
    const BR = { last: 85, broke: true, brokeOn: PREV, pnlPct: -15 }; let x;
    const N = [['a 零成交卻寫今天新跌破', zero({ broke: true, brokeOn: D })], ['a 零成交、說是以前跌破，但原本沒有這個紀錄', zero({ broke: true, brokeOn: PREV })], ['b 零成交、把舊的跌破清掉', zero({ last: 85, pnlPct: -15, broke: false }), BR], ['b 零成交、舊跌破改日期', zero({ last: 85, pnlPct: -15, broke: true, brokeOn: '2026-12-18' }), BR], ['有成交、舊跌破還在卻改成今天才跌破', up({ last: 85, brokeOn: D }), BR],
      ['c 同一把尺，停損線從 97 掉到 90', up({ last: 92 }), { stop: 97, trailOn: true }], ['c 只低一個跳動單位', up({ stop: 96.9, last: 100 }), { stop: 97 }], ['c 除息 0.95，停損線卻低於換算後的 92.15', up({ adj: 0.95, initStop: 85.5, stop: 91 }), { stop: 97 }],
      ['零成交、收盤價卻變了', zero({ last: 99, pnlPct: -1 })], ['今天已經有成交，又說零成交', zero({ days: 11 }), { lastDate: D, days: 11 }],
      ['晚報成交：沒有日期', zero({ lp: 85, broke: true, brokeOn: D }), { lastDate: '2026-12-18' }, OPEN(PREV)], ['晚報成交：日期是今天', zero({ days: 11, lt: D, lp: 85, broke: true, brokeOn: D }), { lastDate: '2026-12-18' }, OPEN(PREV)], ['晚報成交：沒有價格', zero({ days: 11, lt: PREV, broke: true, brokeOn: PREV }), { lastDate: '2026-12-18' }, OPEN(PREV)], ['晚報成交：價格是文字', zero({ days: 11, lt: PREV, lp: '85', broke: true, brokeOn: PREV }), { lastDate: '2026-12-18' }, OPEN(PREV)], ['晚報成交：收 95 沒跌破卻寫跌破', zero({ days: 11, lt: PREV, lp: 95, broke: true, brokeOn: PREV }), { lastDate: '2026-12-18' }, OPEN(PREV)], ['晚報成交：收 85 跌破卻沒寫', zero({ days: 11, lt: PREV, lp: 85 }), { lastDate: '2026-12-18' }, OPEN(PREV)], ['晚報成交：比已經知道的還早', zero({ lt: '2026-12-17', lp: 85, broke: true, brokeOn: '2026-12-17' })], ['晚報成交：沒跌破，但日期比已經知道的還早', zero({ lt: '2026-12-17', lp: 100 })], ['有成交、最後成交日卻寫昨天', up({ lt: PREV, lp: 100 })],
      ['移動停利是文字', up({ trailOn: 'no' })], ['證交所公告停牌，資料卻有成交', up(), {}, { halts: { day: D, tse: ['9999'] } }], ['正常成交、又說今天停牌', up({ halts: [D] }), {}, { halts: { day: D, tse: ['9999'] } }], ['正常成交、又說今天停牌（名單是空的）', up({ halts: [D] }), {}, { halts: { day: D, tse: [] } }], ['正常成交、帶了沒驗過的停牌日', up({ halts: [PREV] })]];
    const bad = []; for (const [k, u, p, kv] of N) { x = await one(u, p, kv); if (!await kept(x)) bad.push([k, x.p, x.c.miss, act(x.t)]); } ok(`${N.length} 種跟原本持倉或停牌名單矛盾的資料：原數字和舊提醒都不動、待核、不叫賣、不合格`, !bad.length, bad);
    for (const [k, o, p] of [['d 沒有版本、寫著跌破', { last: 85, pnlPct: -15 }], ['版本不一樣', { pv: '別的' }]]) { x = await one({ ...up(o), pv: o.pv }, p); ok(`${k}：整筆隔開，原本的持倉不動、不叫賣`, await kept(x) && x.p.chk === 'stale', x); }
    // 正例
    x = await one(zero({ last: 85, pnlPct: -15, broke: true, brokeOn: PREV }), BR); ok('正例：零成交、舊跌破照留，寫原本那天和最後成交', x.c.okAt > 0 && !x.p.chk && x.p.broke && x.p.brokeOn === PREV && x.p.lt === PREV && x.p.lp === 85 && act(x.t) && /12\/21 就跌破了，還沒處理；12\/22 整天沒有成交，最後成交 12\/21 收 85/.test(x.t), [x.p, x.t]);
    x = await one(zero({ last: 85, pnlPct: -15, days: 11, lt: PREV, lp: 85, broke: true, brokeOn: PREV }), { lastDate: '2026-12-18' }, OPEN(PREV)); ok('正例：昨天沒掃到、今天零成交，補報昨天的跌破：寫昨天的日期和價格，不寫成今天', x.c.okAt > 0 && x.p.broke && x.p.brokeOn === PREV && x.p.lt === PREV && x.p.lp === 85 && /12\/21 就跌破了/.test(x.t), [x.p, x.t]);
    x = await one(zero({ last: 95, pnlPct: -5, days: 11, lt: PREV, lp: 95 }), { lastDate: '2026-12-18', ...BR, brokeOn: '2026-12-18', last: 85 }, OPEN(PREV)); ok('正例：後來有新的成交、收盤站回停損線上：舊跌破才可以拿掉', x.c.okAt > 0 && x.p.broke === false && !x.p.brokeOn && x.p.lp === 95, x.p);
    x = await one(up({ last: 95 }), BR); ok('正例：今天有成交、站回停損線上：舊跌破拿掉', x.c.okAt > 0 && x.p.broke === false && x.p.lt === D, x.p);
    x = await one(up({ last: 85 }), { lastDate: D, days: 11 }); ok('正例：同一天重掃，收盤更正成 85：當天跌破', x.c.okAt > 0 && x.p.broke && x.p.brokeOn === D && act(x.t), x.p);
    x = await one(up({ stop: 98, last: 100 }), { stop: 97 }); ok('正例：停損線往上', x.c.okAt > 0 && x.p.stop === 98, x.p);
    x = await one(up({ adj: 0.95, initStop: 85.5, stop: 92.2 }), { stop: 97 }); ok('正例：除息 0.95，停損線跟著換算成 92.2', x.c.okAt > 0 && x.p.stop === 92.2, x.p);
    // Worker 自己先換算除權息：換算完的那一份也要過同樣的檢查，原本送來的那一列不會被改
    const EX = { swingFired: { exr: { day: D, ids: { a: 0.95 } } } }; x = await one(up({ last: 88 }), {}, EX); ok('正例：盤中先看到除息：先換算再判斷，88 沒有跌破 85.5', x.c.okAt > 0 && x.p.stop === 85.5 && x.p.adj === 0.95 && x.p.broke === false && !x.p.brokeOn, x.p);
    x = await one(up({ last: 85, brokeOn: D }), {}, EX); ok('正例：除息後還是跌破：日期是今天', x.c.okAt > 0 && x.p.broke && x.p.brokeOn === D && x.p.stop === 85.5, x.p); x = await one(up({ last: 85, brokeOn: PREV }), { ...BR }, EX); ok('正例：除息、舊跌破還在：日期不變', x.c.okAt > 0 && x.p.brokeOn === PREV, x.p);
    x = await one(up({ last: 92, stop: 90 }), { stop: 97 }, EX); ok('除息換算之後，停損線還是比原本的低（85.5 < 92.15）：不寫', await kept(x), x.p); x = await one(up({ last: 104.5, hiClose: 105 }), {}, EX); ok('正例：除息當天創新高（換算後）：最高收盤跟著今天，不會誤擋', x.c.okAt > 0 && x.p.hiClose === 104.5, x.p);
    x = await one(up({ adj: 0.015, initStop: 1, stop: 90 }), { adj: 0.015 }, { swingFired: { exr: { day: D, ids: { a: 0.5 } } } }); ok('換算之前沒問題、換算之後比例離譜：不寫', await kept(x), x.p);
    // 停牌、分割
    const H = (o, p, kv) => one({ id: 'a', code: '9999', day: D, chk: 'halt', err: '停牌', halts: [D], ...o }, p, kv), SP = (o, p) => one({ id: 'a', code: '9999', day: D, chk: 'split', err: '減資或分割停牌中', evl: '2026-12-16', ev: '2026-12-17', evs: 0.8, ...o }, p);
    const HB = []; for (const [k, tse, p] of [['名單是空的', { day: D, tse: [] }], ['沒有抓到名單', undefined], ['名單是昨天的', { day: PREV, tse: ['9999'] }], ['今天已經有成交', { day: D, tse: ['9999'] }, { lastDate: D }]]) { x = await H({}, p, tse ? { halts: tse } : {}); if (x.p.halts || !await kept(x)) HB.push([k, x.p]); } ok('停牌沒有證據、或跟成交矛盾：待核，那一天不存進停牌日', !HB.length, HB);
    x = await H({}, {}, { halts: { day: D, tse: ['9999'] } }); ok('正例：Worker 自己的名單也有：算合格，存下停牌日，不叫賣', x.c.okAt > 0 && x.p.halts.join() === D && x.p.chk === 'halt' && !act(x.t), x.p);
    x = await SP({}, {}); ok('分割說最後成交 12/16，持倉卻有 12/21 的成交：待核、不合格', await kept(x), x); x = await SP({}, { lastDate: '2026-12-16' }); ok('正例：真的從 12/17 停到今天：算合格，這檔先核對', x.c.okAt > 0 && x.p.chk === 'split', x);
    x = await SP({}, { lastDate: PREV, zero: true, lt: '2026-12-16', lp: 100 }); ok('正例：之後幾天都是零成交，最後成交還是 12/16：一樣合格', x.c.okAt > 0, x); x = await SP({ halts: [D] }, { lastDate: '2026-12-16' }); ok('分割的那一列帶了沒有證據的停牌日：不合格、不存', !x.c.okAt && !x.p.halts, x.p);
    const MC = []; for (const close of [[99], '99', '99a', NaN, Infinity, -1, 0, null, true, {}]) { x = await one(up(), {}, {}, { market: { date: D, close, upper: 1, lower: 1, trend: 1 } }); if (x.c.okAt || !/大盤的日期或收盤價不對/.test(x.c.miss.join()) || E.kv['ok:' + D]) MC.push(close); } ok('大盤收盤價不是正的數字（10 種）：不合格、沒有保護副本', !MC.length, MC);
    // 推播 q、版本、首頁、更正、重掃連在一起
    E = env({ halts: { day: D, tse: [] } }); await ing(E, '14:47', { raw: 'log', positions: [{ ...up({ halts: [D] }), pv: PV }] }); const rid0 = E.kv.swing.scan.rid; let q = (await call(E, '/swing/state', {}, at('14:48'))).j; ok('矛盾的那一版：推播記不合格、首頁也不合格、成績不算準時', E.kv.swingPush.q === 0 && E.kv.swingPush.ver === rid0 && q.okNow === false && !rec(E).ok, [E.kv.swingPush, q.okNow]);
    await ing(E, '14:55', { positions: [up({ pv: PV })] }); await run(E, '14:55', '14:56'); q = (await call(E, '/swing/state', {}, at('14:57'))).j; ok('重掃補齊：送一則更正，新版本合格，待核解除，成績用更正那一版', E.sent.length === 2 && /^🔄 更正/.test(E.sent[1]) && q.okNow && E.kv.fixPush.q === 1 && E.kv.fixPush.ver === q.scan.rid && q.scan.rid !== rid0 && !q.positions[0].chk && !q.positions[0].halts && rec(E).ok === at('14:55'), [E.sent, E.kv.fixPush, q.positions]);
    r = await call(E, '/swing/edit', { body: { id: 'a', date: '2026-12-01' } }, at('14:58')); ok('改買進日：原本的天數和提醒都留著，標成天數待核', r.status === 200 && E.kv.swing.positions[0].days === 11 && E.kv.swing.positions[0].expire === false && /買進日從/.test(E.kv.swing.positions[0].dchk), r.j);
  });

  await sec('58-B3-1 真正的掃描函式算出來的資料', async () => {
    const { updatePos, parseDaily } = require('./scan.js'), ds = []; for (let t = Date.parse('2026-08-03T09:00:00+08:00'); t <= at('09:00'); t += 864e5) if (new Date(t + 288e5).getUTCDay() % 6) ds.push(t);
    const wk = to => ds.filter(t => t >= at('00:00', '2026-10-01') && t <= at('23:00', to)).length;      // 以前算過的天數要跟日線對得上
    // 收盤都是 100，最後幾天照 tail；v = 0 是整天零成交（價格照抄前一天）
    const bars = tail => { const c = ds.map((t, i) => { const k = i - (ds.length - tail.length); return k < 0 ? [100, 5e5] : tail[k]; }); return parseDaily({ timestamp: ds.map(t => t / 1000), events: {}, indicators: { quote: [{ open: c.map(x => x[0]), high: c.map(x => x[0] + (x[1] ? 0.5 : 0)), low: c.map(x => x[0] - (x[1] ? 0.5 : 0)), close: c.map(x => x[0]), volume: c.map(x => x[1]) }], adjclose: [{ adjclose: c.map(x => x[0]) }] } }); };
    const real = async (tail, p, trd, kv) => { E = env({ ...kv, swing: { positions: [P({ date: '2026-10-01', days: wk((p || {}).lastDate || PREV), ...p })], closed: [], rev: 'r' } }); const pv = (await call(E, '/swing/state', {}, at('14:40'))).j.positions[0].pv, u = { ...updatePos(E.kv.swing.positions[0], bars(tail), ds.map(t => t - 9 * 36e5), false, trd), day: D, pv }; await ing(E, '14:47', { raw: true, positions: [JSON.parse(JSON.stringify(u))] }); return { u, p: E.kv.swing.positions[0], c: E.kv.swing.scan, t: E.sent.join() }; };
    let x = await real([[101, 5e5]], {}, true); ok('一般日：合格', x.c.okAt > 0 && !x.p.chk && x.p.last === 101 && x.p.lt === D && x.p.days > 50, [x.u, x.p, x.c.miss]);
    x = await real([[92, 5e5], [85, 5e5]], {}, true); ok('今天跌破：合格、叫賣、日期是今天', x.c.okAt > 0 && x.p.broke && x.p.brokeOn === D && /要賣/.test(x.t), [x.u, x.p, x.c.miss]);
    x = await real([[100, 0]], {}, false); ok('今天零成交：合格、不叫賣、最後成交是昨天', x.c.okAt > 0 && x.p.zero && !x.p.broke && x.p.lt === PREV && !/要賣/.test(x.t), [x.u, x.p, x.c.miss]);
    x = await real([[92, 5e5], [85, 5e5], [85, 0]], { last: 85, broke: true, brokeOn: PREV }, false); ok('昨天跌破、今天零成交：提醒留著，日期還是昨天', x.c.okAt > 0 && x.p.broke && x.p.brokeOn === PREV, [x.u, x.p, x.c.miss]);
    x = await real([[92, 5e5], [85, 5e5], [85, 0]], { lastDate: '2026-12-18' }, false, OPEN(PREV)); ok('昨天跌破但那天沒掃到、今天零成交：補報昨天的日期和價格', x.c.okAt > 0 && x.p.broke && x.p.brokeOn === PREV && x.p.lp === 85, [x.u, x.p, x.c.miss]);
    x = await real([[92, 5e5], [85, 5e5], [84, 5e5], [84, 0]], { last: 85, lastDate: '2026-12-18', broke: true, brokeOn: '2026-12-18' }, false, OPEN(PREV)); ok('上週五就跌破、昨天沒掃到、今天零成交：跌破日還是上週五', x.c.okAt > 0 && x.p.brokeOn === '2026-12-18' && x.p.lt === PREV && x.p.lp === 84, [x.u, x.p, x.c.miss]);
    x = await real([[100, 5e5]], { stop: 97, trailOn: true }, true); ok('原本停損線 97：掃描照樣送 97，不會變低', x.c.okAt > 0 && x.p.stop === 97, [x.u, x.p, x.c.miss]);
  });

  await sec('60-B3-1、B3-2 最後成交日、持有天數、今天的停牌', async () => {
    const pvOf = p => [p.date, p.price, p.shares, p.A ?? '', p.split ? p.split.d + ':' + p.split.s : '', p.rs || ''].join('|'), F = '2026-12-18';
    // 一律 raw、fmt 2：不補欄位。送完看持倉、舊警戒、合格、推播、成績、副本
    const first = async (u, p = {}, kv = {}) => { E = env({ swing: { positions: [P({ ...('log' in u ? { date: '2026-10-01' } : {}), ...p })], closed: [], rev: 'r' }, ...kv }); const was = JSON.parse(JSON.stringify(E.kv.swing.positions[0])); r = await ing(E, '14:47', { raw: 'log', positions: [{ pv: pvOf(was), ...u }] }); return { was, p: E.kv.swing.positions[0], c: E.kv.swing.scan, t: E.sent.join('\n') }; };
    const act = t => /要賣|全部賣|🔴/.test(t), Z = o => up({ zero: true, days: 10, skip: 1, ...o }), br = (on, lp = 80) => ({ lt: on, lp, broke: true, brokeOn: on }), HL = (tse, day = D) => ({ halts: { day, tse } }), okd = x => x.c.okAt > 0 && !x.p.chk;
    // 沒過的：除了 chk、err 一個字都不動，不合格、沒有副本、成績不算、推播和網頁都沒有賣出字樣
    const kept = async x => { const { chk, err, ...a } = x.p, { chk: c0, err: e0, ...b } = x.was, st = await call(E, '/swing/state', {}, at('14:48')); await go(E, at('14:48'), () => W.closeRun(E.env, at('14:48'))); return JSON.stringify(a) === JSON.stringify(b) && !!chk && !x.c.okAt && !st.j.okNow && !E.kv['ok:' + D] && E.kv.swingPush.q === 0 && !rec(E).ok && /1 檔持倉沒有算出來/.test(x.c.miss.join()) && !act(x.t) && /先核對/.test(x.t); };
    // 價格都對、只有天數沒有依據：今天的收盤和停損照樣寫，天數和到期提醒凍結，不合格、沒有副本和成績，不會因為天數叫賣
    const waited = async x => { const K = ['days', 'skip', 'unk', 'expire', 'expireTomorrow', 'dl', 'date'], st = await call(E, '/swing/state', {}, at('14:48')); await go(E, at('14:48'), () => W.closeRun(E.env, at('14:48'))); return !x.p.chk && !!x.p.dchk && x.p.lastDate === D && K.every(k => x.p[k] === x.was[k]) && !x.c.okAt && !st.j.okNow && !E.kv['ok:' + D] && E.kv.swingPush.q === 0 && !rec(E).ok && x.c.miss.join() === '1 檔的持有天數待核' && act(x.t) === (!!x.p.broke || !!x.was.expire) && /原本確認的是第/.test(x.t); };
    const wds = (from, to) => { const L = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) if (new Date(t).getUTCDay() % 6) L.push(new Date(t).toISOString().slice(0, 10)); return L; };
    // 逐日紀錄：買進後每個平日都有成交，再照 o 改幾天（null = 那天休市，沒有這一筆）
    const LOG = (o = {}, from = '2026-10-01') => wds(from, D).map(d => [d, d in o ? o[d] : 't']).filter(x => x[1]), cnt = L => { const n = k => L.filter(x => x[1] === k).length, days = Math.max(1, n('t')); return { log: L, days, skip: Math.max(0, L.length - days), unk: n('u'), expire: days >= 60, expireTomorrow: days === 59 }; };
    const N57 = LOG().length - 1;      // 到 12/21 為止的平日數
    let x = await first(Z({ days: 11, ...br(PREV) }), { lastDate: F }, OPEN(PREV)); ok('正例（60 的對照例）：前次 12/18，補報 12/21 收 80：跌破日 12/21，合格、叫賣', okd(x) && x.p.broke && x.p.brokeOn === PREV && x.p.lt === PREV && x.p.lp === 80 && x.p.days === 11 && act(x.t), [x.p, x.c.miss]);
    const B = [['12/21 既停牌又跌破', Z({ days: 11, ...br(PREV), halts: [PREV] }), { lastDate: F, halts: [PREV] }], ['同上，來件不帶停牌日', Z({ days: 11, ...br(PREV) }), { lastDate: F, halts: [PREV] }], ['停牌日補報成交，沒寫跌破', Z({ days: 11, lt: PREV, lp: 100 }), { lastDate: F, halts: [PREV] }],
      ['週六 12/19 跌破', Z({ days: 11, ...br('2026-12-19') }), { lastDate: F }], ['週日 12/20 跌破', Z({ days: 11, ...br('2026-12-20') }), { lastDate: F }], ['週六有成交、沒跌破', Z({ days: 11, lt: '2026-12-19', lp: 100 }), { lastDate: F }], ['原本記的跌破日就是週日', Z({ last: 85, pnlPct: -15, broke: true, brokeOn: '2026-12-20' }), { last: 85, broke: true, brokeOn: '2026-12-20' }],
      ['12/21 已知收 100，改說 80、沒跌破', Z({ lt: PREV, lp: 80 })], ['12/21 已知收 100，改說 100.02', Z({ lt: PREV, lp: 100.02 })], ['存過的最後成交 12/18 收 100，改說 95', Z({ lt: F, lp: 95 }), { zero: true, lt: F, lp: 100 }], ['除息 0.95 之後還送換算前的 100', Z({ adj: 0.95, initStop: 85.5, lt: PREV, lp: 100 })],
      ['天｜10 天變 60 天、今天零成交', Z({ days: 60, expire: true }), { date: '2026-09-01' }], ['天｜10 天變 60 天、今天有成交', up({ days: 60, expire: true }), { date: '2026-09-01' }], ['天｜59 天、今天零成交卻變 60 天', Z({ days: 60, expire: true }), { days: 59 }], ['天｜有成交、多算一天', up({ days: 12 })], ['天｜有成交、少算一天', up({ days: 10 })], ['天｜零成交、少算一天', Z({ days: 9 })], ['天｜同一天重掃又加一天', up({ days: 12 }), { lastDate: D, days: 11 }], ['天｜漏掃一天、有成交、多補一天', up({ days: 12 }), { lastDate: F }], ['天｜沒算過的持倉直接寫 11 天', up(), { adj: undefined, days: 1, lastDate: '2026-10-01' }], ['天｜天數待核的 3 天憑空不見', up({ unk: 0 }), { unk: 3, skip: 3 }],
      ['12/21 掃描過是零成交，改說那天收 80 跌破', Z({ days: 11, ...br(PREV) }), { zero: true, lt: F, lp: 100 }]];
    const bad = []; for (const [k, u, p] of B) { x = await first(u, p, /晚報|補報|12\/21/.test(k) ? OPEN(PREV) : {}); if (!await (/^天/.test(k) ? waited : kept)(x)) bad.push([k, x.p, x.c.miss, act(x.t)]); } ok(`B3-1 ${B.length} 種：週末、停牌日、改掉已知收盤價、天數沒有依據：原本的持倉和舊警戒都不動，不合格、不叫賣、沒有副本和成績`, !bad.length, bad);
    // 逐日紀錄
    x = await first(up(cnt(LOG())), { days: N57 }); ok('正例：每個平日都有成交，逐日紀錄加起來剛好：合格', okd(x) && x.p.days === N57 + 1 && x.p.log === undefined, [x.p, x.c.miss]);
    x = await first(up(cnt(LOG({ '2026-10-09': null }))), { days: N57 - 1 }); ok('正例：國定假日沒有這一筆：合格', okd(x) && x.p.days === N57, [x.p, x.c.miss]);
    x = await first(up(cnt(LOG())), { days: N57 - 2, lastDate: '2026-12-17' }, OPEN(F, PREV)); ok('正例：漏掃兩天，逐日紀錄補得上：合格', okd(x) && x.p.days === N57 + 1, [x.p, x.c.miss]);
    x = await first(up(cnt(LOG())), { days: N57 - 3, skip: 3, unk: 3 }); ok('64-B3-2 舊版只存總數、有 3 天待核，現在都查到有成交：看不出是不是同一組，證據不足、請你確認', await waited(x) && /證據不足/.test(x.p.dchk) && x.p.dprop.days === N57 + 1, [x.p, x.c.miss]);
    x = await first(up(cnt(LOG({ '2026-12-10': 'u' }))), { days: N57, skip: 0, unk: 0 }); ok('以前有成交的一天，這次沒有資料：天數不減，留著原本的，列成天數待核', await waited(x) && x.p.dprop.days === N57 && x.p.dprop.unk === 1, [x.p, x.c.miss]);
    x = await first(Z({ ...cnt(LOG({ [PREV]: 'h', [D]: 'z' })), lt: F, lp: 100, halts: [PREV] }), { days: N57 - 1, skip: 1, zero: true, lt: F, lp: 100, halts: [PREV] }); ok('正例：昨天官方停牌、今天零成交：天數不變，最後成交還是 12/18', okd(x) && x.p.days === N57 - 1 && x.p.skip === 2 && x.p.lt === F && x.p.halts.join() === PREV, [x.p, x.c.miss]);
    x = await first(Z({ ...cnt(LOG({ [D]: 'z' })), ...br(PREV) }), { days: N57 - 1, skip: 1, zero: true, lt: F, lp: 100 }); ok('12/21 當時確認零成交，後來卻說那天收 80 跌破：整列不收，不叫賣', await kept(x) && /補報的，逐日紀錄還不能用/.test(x.p.err), [x.p, x.c.miss]);
    { const L = [...wds('2026-09-30', D)].map(d => [d, 't']), c = cnt(L); x = await first(up({ ...c }), { date: '2026-09-30', days: L.length - 1 }); ok('正例：真的滿 60 天（逐日紀錄 60 筆成交）：合格、叫賣', c.days === 60 && okd(x) && x.p.expire && act(x.t), [c.days, x.p, x.c.miss]); }
    x = await first(up({ days: 60, expire: true }), { days: 59 }); ok('正例：原本 59 天，今天有成交：滿 60 天', okd(x) && x.p.expire && act(x.t), [x.p, x.c.miss]);
    x = await first(Z({ adj: 0.95, initStop: 85.5, lt: PREV, lp: 95 })); ok('正例：除息 0.95，已知的 100 換算成 95：合格', okd(x) && x.p.lp === 95, [x.p, x.c.miss]);
    x = await first(up(cnt(LOG())), { adj: undefined, days: 1, lastDate: '2026-10-01' }, OPEN(...wds('2026-10-02', PREV))); ok('正例：第一次掃描，每一天都有開市依據：合格', okd(x) && x.p.days === N57 + 1, [x.p, x.c.miss]);
    const full = { days: N57, skip: 0, unk: 0 }, g = LOG(), G = [['天｜天數跟紀錄不一樣', { ...cnt(g), days: 60, expire: true, expireTomorrow: false }], ['天｜待核天數不一樣', { ...cnt(g), unk: 1 }], ['天｜不算的天數不一樣', { ...cnt(g), skip: 1 }], ['今天有成交、紀錄寫零成交', { ...cnt(LOG({ [D]: 'z' })) }], ['紀錄沒有今天', cnt(LOG({ [D]: null }))], ['有週末', cnt([...g.slice(0, 2), ['2026-10-03', 't'], ...g.slice(2)]), { ...full, days: N57 + 1 }], ['日期重複', cnt([...g.slice(0, 2), g[1], ...g.slice(2)]), { ...full, days: N57 + 1 }], ['日期倒著', cnt([...g].reverse())], ['買進以前的', cnt([['2026-09-30', 't'], ...g]), { ...full, days: N57 + 1 }], ['狀態看不懂', cnt(LOG({ '2026-12-10': 'x' })), { ...full, days: N57 - 1, skip: 1 }], ['天｜原本滿 60 天的提醒被清掉', cnt(g), { ...full, expire: true }], ['不是陣列', { ...cnt(g), log: 'x' }], ['空的', { ...cnt(g), log: [] }], ['每筆多一格', { ...cnt(g), log: g.map(e => [...e, 1]) }],
      ['天｜以前的天數憑空多一天（那天以前是休市）', cnt(g), { ...full, days: N57 - 1 }], ['天｜以前有成交的一天變成零成交', cnt(LOG({ '2026-12-10': 'z' }))], ['天｜以前有成交的一天整筆不見', cnt(LOG({ '2026-12-10': null }))], ['最後成交那天變成零成交', cnt(LOG({ [PREV]: 'z' })), { ...full, unk: 0, skip: 1, days: N57 - 1 }], ['停牌日寫有成交', { ...cnt(g), halts: ['2026-12-10'] }, { ...full, days: N57 - 1, skip: 1, halts: ['2026-12-10'] }], ['停牌沒有證據', cnt(LOG({ '2026-12-10': 'h' })), { ...full, days: N57 - 1, skip: 1 }], ['天｜多補的天數其實是以前的停牌日', cnt(LOG({ '2026-12-10': 'h' })), { ...full, days: N57 - 2, skip: 1, halts: ['2026-12-10'] }]];
    bad.length = 0; for (const [k, o, p] of G) { x = await first(up(o), p || full); if (!await (/^天/.test(k) ? waited : kept)(x)) bad.push([k, x.p, x.c.miss, act(x.t)]); }
    for (const [k, o, p] of [['最後成交日跟紀錄不一樣', { ...cnt(LOG({ [D]: 'z' })), lt: F, lp: 100 }, { ...full, days: N57 - 1, lastDate: F }], ['紀錄多出成交，卻沒寫最後成交日', cnt(LOG({ [D]: 'z' })), { ...full, days: N57 - 1, lastDate: F }], ['今天零成交、紀錄寫不知道', { ...cnt(LOG({ [D]: 'u' })), lt: PREV, lp: 100 }, full]]) { x = await first(Z(o), p); if (!await kept(x)) bad.push([k, x.p, x.c.miss, act(x.t)]); }
    ok(`B3-1 逐日紀錄 ${G.length + 3} 種對不起來：都不寫、不合格、不叫賣`, !bad.length, bad);
    // 今天的停牌：只認今天最新的官方名單
    const T = { halts: [D] }, hr = o => ({ id: 'a', code: '9999', day: D, chk: 'halt', err: '停牌', halts: [D], ...o }), S80 = up({ last: 80, pnlPct: -20, broke: true, brokeOn: D });
    x = await first(hr(), T, HL(['9999'])); ok('正例：今天的名單有它：合格，停牌日留著，不叫賣', x.c.okAt > 0 && x.p.chk === 'halt' && x.p.halts.join() === D && !act(x.t), [x.p, x.c.miss]);
    const H = [['名單讀不到，說停牌', hr(), {}], ['名單是空的，說停牌', hr(), HL([])], ['名單沒有它，說停牌', hr(), HL(['9998'])], ['名單是昨天的，說停牌', hr(), HL(['9999'], PREV)], ['名單有它，說停牌卻不寫日期', hr({ halts: undefined }), HL(['9999'])],
      ['名單讀不到，正常成交收 80', S80, {}], ['名單是空的，正常成交收 80', S80, HL([])], ['名單有它，正常成交收 80', S80, HL(['9999'])], ['名單有它，正常成交又帶停牌日', { ...S80, halts: [D] }, HL(['9999'])], ['名單沒有它，正常成交卻帶停牌日', { ...S80, halts: [D] }, HL(['9998'])], ['名單讀不到，零成交', Z({ lt: PREV, lp: 100 }), {}], ['名單有它，零成交、不寫停牌日', Z({ lt: PREV, lp: 100 }), HL(['9999'])],
      ['名單讀不到，分割停牌中', { id: 'a', code: '9999', day: D, chk: 'split', err: '分割', evl: PREV, ev: D, evs: 0.8 }, {}]];
    bad.length = 0; for (const [k, u, kv] of H) { x = await first(u, T, kv); if (!await kept(x) || x.p.halts.join() !== D) bad.push([k, x.p, x.c.miss, act(x.t)]); } ok(`B3-2 今天已經記停牌，${H.length} 種名單缺失、衝突或來件沒寫：停牌紀錄留著，不合格、不叫賣、沒有副本和成績`, !bad.length, bad);
    x = await first(S80, T, {}); await kept(x); Object.assign(E.kv, HL(['9998'])); E.sent = []; await ing(E, '14:55', { raw: 'log', positions: [{ ...S80, pv: pvOf(x.was) }] }); await run(E, '14:55', '14:56'); x = E.kv.swing.positions[0]; ok('重掃時名單抓到了、而且沒有它：更正成當天跌破，今天的停牌紀錄拿掉，送一則更正', !x.chk && x.broke && x.brokeOn === D && x.halts === undefined && E.sent.length === 1 && /^🔄 更正/.test(E.sent[0]) && act(E.sent[0]) && rec(E).ok === at('14:55') && !!E.kv['ok:' + D], [x, E.sent]);
    x = await first({ ...S80, skip: 1 }, { halts: [PREV, D], lastDate: F }, HL(['9998'])); ok('更正只拿掉今天，以前驗過的停牌日照留', okd(x) && x.p.halts.join() === PREV, [x.p, x.c.miss]);
    x = await first(hr(), T, {}); ok('沒有名單可以證明：不寫成已經停牌', x.p.chk === 'data' && /沒有最新的官方停牌名單/.test(x.p.err), x.p); await kept(x); Object.assign(E.kv, HL(['9999'])); E.sent = []; await ing(E, '14:55', { raw: true, positions: [{ ...hr(), pv: pvOf(x.was) }] }); x = E.kv.swing.positions[0]; ok('重掃時名單抓到了、有它：改成確認停牌，合格、不叫賣', x.chk === 'halt' && x.err === '停牌' && E.kv.swing.scan.okAt > 0 && !act(E.sent.join()), [x, E.sent]);
    x = await first(up({ skip: 1 }), { halts: [PREV], lastDate: F }, {}); ok('正例：以前驗過的停牌日不用今天的名單，今天正常成交', okd(x) && x.p.halts.join() === PREV, [x.p, x.c.miss]);
    // 副本：補回時今天的停牌一樣要重新看名單
    for (const [k, tse, want] of [['名單還在', ['9999'], true], ['名單讀不到', null, false], ['名單是空的', [], false]]) { x = await first(hr(), T, HL(['9999'])); const s = E.kv.swing; s.scan = { ...s.scan, miss: ['x'], rid: 'bad' }; delete s.scan.okAt; delete s.scan.pvs; if (tse) E.kv.halts = { day: D, tse }; else delete E.kv.halts; let h; await go(E, at('14:52'), async () => { h = await W.healScan(E.env, at('14:52')); }); ok(`停牌那天的保護副本，${k}：${want ? '補得回來' : '不補'}`, h === want && !!E.kv.swing.scan.okAt === want, [h, E.kv.swing.scan]); }
    // 62：逐日狀態的變化、漏掃、補報、改買進日、重審
    const base = async (o = {}, p = {}, kv = {}) => { const L = LOG(o).slice(0, -1), c = cnt(L); return { L, p: { ...c, log: undefined, dl: '2026-10-01:' + wds('2026-10-01', PREV).map(d => (L.find(e => e[0] === d) || [0, '-'])[1]).join(''), ...p }, kv }; }, md = d => d.slice(5).replace('-', '/'), T10 = '2026-12-10';
    const step = async (from, to, p = {}, kv = {}, u = {}) => { const b = await base({ [T10]: from }, p); return first(up({ ...cnt(LOG({ [T10]: to })), ...u }), { date: '2026-10-01', ...b.p }, kv); };
    const HV = { t: '有成交', z: '零成交', u: '不知道' }, tr = [];
    for (const [a, b, good, kv] of [['t', 't', 1], ['z', 'z', 1], ['u', 'u', 1], [null, null, 1], ['u', 't', 1], ['u', 'z', 1], ['t', 'u', 0], ['t', 'z', 0], ['t', null, 0], ['z', 't', 0], ['z', 'u', 0], ['z', null, 0], ['u', null, 0], [null, 't', 0], [null, 'u', 0], [null, 'z', 0], [null, 't', 1, OPEN(T10)], ['t', null, 0, OPEN(T10)]]) {
      x = await step(a, b, {}, kv || {}); const c = cnt(LOG({ [T10]: b }));
      if (!(good ? okd(x) && !x.p.dchk && x.p.days === c.days && x.p.unk === c.unk : await waited(x) && (/12\/10/.test(x.p.dchk)) && (kv ? !x.p.dprop : x.p.dprop.days === c.days))) tr.push([a, b, x.p, x.c.miss]);
    }
    ok('62-B3-2 某一天的狀態變化 18 種：沒變、「不知道」查到了、有開市依據的才接受；其他天數不動、列出是哪一天', !tr.length, tr);
    x = await step('u', 'h', { halts: [T10] }, {}, { halts: [T10] }); ok('正例：以前不知道的那天，是驗過的官方停牌', okd(x) && x.p.days === N57 && x.p.unk === 0, x.p);
    x = await step('t', 't', { dl: '2026-10-01:ttt' }); ok('64-B3-2 存著的逐日紀錄長度不對：不退回只核對總天數，留著原本的、待核', await waited(x) && /逐日紀錄的格式或長度不對/.test(x.p.dchk) && x.p.dprop.days === N57 + 1, x.p);
    x = await step('t', 't', { dl: '2026-10-01:---' + 't'.repeat(N57) }); ok('存著的逐日紀錄天數對、長度不對：一樣待核', await waited(x), x.p);
    // 原本的 59 天、明天到期：各種縮水都不能把天數和提醒洗掉
    const L60 = wds('2026-09-30', D).map(d => [d, 't']), P59 = { date: '2026-09-30', days: 59, expireTomorrow: true }, only = k => cnt(L60.slice(-k)), dropU = L60.filter(e => !['2026-12-10', '2026-12-11', '2026-12-14'].includes(e[0]));
    const S1 = [['只剩一天（59 變 1）', only(1), P59], ['只剩一天、有寫 skip', only(1), { ...P59, skip: 0, unk: 0 }], ['58 天變不知道（59 變 2）', cnt(L60.map((e, i) => (i && i < 59 ? [e[0], 'u'] : e))), { ...P59, skip: 0, unk: 0 }], ['1 天變不知道', cnt(L60.map((e, i) => (i === 40 ? [e[0], 'u'] : e))), { ...P59, skip: 0, unk: 0 }],
      ['舊的 3 天不知道整筆不見', cnt(dropU), { date: '2026-09-30', days: 56, skip: 3, unk: 3 }], ['沒有逐日紀錄', { log: undefined, days: 60, skip: 0, unk: 0, expire: true, expireTomorrow: false }, P59], ['沒有逐日紀錄、待核寫 800', { log: undefined, days: 11, skip: 0, unk: 800 }, {}], ['沒有逐日紀錄、不算的寫 1', { log: undefined, days: 11, skip: 1, unk: 0 }, {}]], b1 = [], b2 = [];
    for (const last of [100, 80]) for (const [k, o, p] of S1) { x = await first({ ...up({ last }), ...o }, p); if (!await waited(x) || x.p.last !== last || x.p.broke !== (last === 80)) (last === 80 ? b2 : b1).push([k, x.p, x.c.miss]); }
    ok(`62-B3-1、2 天數縮水或沒有依據 ${S1.length} 種、今天收 100：天數和明天到期的提醒都留著、待核、不合格、沒有副本`, !b1.length, b1); ok(`同樣 ${S1.length} 種、今天真的跌破收 80：今天的跌破照樣寫、照樣提醒，天數分開列待核`, !b2.length, b2);
    x = await first(up(only(1)), { ...P59, days: 60, expire: true, expireTomorrow: false }); ok('以前已經滿 60 天：不會被一天的紀錄洗掉，照樣提醒賣出，天數另外列待核', await waited(x) && x.p.expire === true && /持有滿 60 天/.test(x.t), [x.p, x.t]);
    // 漏掃的日子
    const gap = { ...full, days: N57 - 2, lastDate: '2026-12-17' };
    for (const [k, kv, o, good, re] of [['兩天都有開市依據', OPEN(F, PREV), {}, 1], ['都沒有依據', {}, {}, 0, /12\/18 有沒有開市還沒有依據/], ['只有一天有依據', OPEN(F), {}, 0, /12\/21 有沒有開市/], ['查過但沒有開市證據', { runs: { L: [F, PREV].map(d => ({ d, day: 'unk', ask: {} })) } }, {}, 0, /12\/18/], ['你確認過休市的那天卻說有成交', { runs: { L: [] }, runsOff: { [F]: 1, [PREV]: 1 } }, {}, 0, /12\/18/],
      ['有開市的那天沒有寫', OPEN(F, PREV), { [PREV]: null }, 0, /12\/21 有開市，逐日紀錄卻沒有寫/], ['沒寫那天、也沒有休市依據', OPEN(F), { [PREV]: null }, 0, /12\/21 沒有寫在逐日紀錄裡/], ['沒寫的那天你確認過休市', { ...OPEN(F), runsOff: { [PREV]: 1 } }, { [PREV]: null }, 1], ['漏掃那天是不知道、有開市依據', OPEN(F, PREV), { [PREV]: 'u' }, 1]]) { x = await first(up(cnt(LOG(o))), gap, kv); ok(`62-B3-1 漏掃兩天，${k}：${good ? '補得上，合格' : '天數凍結、待核'}`, good ? okd(x) && !x.p.dchk && x.p.days === cnt(LOG(o)).days : await waited(x) && re.test(x.p.dchk), [x.p, x.c.miss]); }
    // 補報的跌破：要有開市依據
    for (const [k, kv, p] of [['沒有任何依據', {}, {}], ['查過但沒有證據', { runs: { L: [{ d: PREV, day: 'unk', ask: {} }] } }, {}], ['你確認過休市', { runs: { L: [] }, runsOff: { [PREV]: 1 } }, {}], ['沒算過的持倉', {}, { adj: undefined, days: 1 }]]) { x = await first(Z({ ...cnt(LOG({ [D]: 'z' })), ...br(PREV) }), { ...full, days: N57 - 1, lastDate: F, ...p }, kv); ok(`62-B3-1 補報昨天跌破，${k}：不建立歷史賣出`, await kept(x) && (/休市/.test(k) ? /12\/21 你確認過休市/ : /還沒有依據/).test(x.p.err), [x.p, x.c.miss]); }
    x = await first(Z({ ...cnt(LOG({ [D]: 'z' })), ...br(PREV) }), { ...full, days: N57 - 1, lastDate: F }, OPEN(PREV)); ok('正例：補報昨天跌破，那天有看到開盤：跌破日是昨天，合格、叫賣', okd(x) && x.p.brokeOn === PREV && act(x.t), [x.p, x.c.miss]);
    x = await first({ ...Z({ days: 11, skip: 1, ...br(PREV) }), log: undefined }, { lastDate: F }, OPEN(PREV)); ok('補報的成交沒有逐日紀錄：整列不收', await kept(x), x.p);
    { const b = await base({ [PREV]: 'u' }, { zero: false }); x = await first(Z({ ...cnt(LOG({ [D]: 'z' })), ...br(PREV) }), { date: '2026-10-01', ...b.p, lt: F, lp: 100 }); ok('正例：昨天原本是「不知道」，後來查到收 80：可以補上', okd(x) && x.p.brokeOn === PREV, [x.p, x.c.miss]); }
    // 買進日、第一次計算、少太多天
    for (const [k, u, p, re, prop] of [['買進日那天沒有紀錄', cnt(LOG({ '2026-10-01': null })), full, /買進日那天沒有紀錄/, 0], ['連續 9 個平日沒寫', cnt(LOG(Object.fromEntries(wds('2026-11-02', '2026-11-12').map(d => [d, null])))), { ...full, days: N57 - 9 }, /不可能都是休市/, 0], ['分散少了 14 天', cnt(LOG(Object.fromEntries(wds('2026-10-05', '2026-11-30').filter((d, i) => i % 2 === 0).slice(0, 14).map(d => [d, null])))), { ...full, days: N57 - 14 }, /不可能都是休市/, 0], ['第一次計算就滿 60 天', cnt(L60), { date: '2026-09-30', adj: undefined, days: 1 }, /第一次計算就已經滿/, 1]]) { x = await first(up(u), p); ok(`62-B3-1 ${k}：天數凍結、待核`, await waited(x) && re.test(x.p.dchk) && !!x.p.dprop === !!prop, x.p); }
    x = await first(up(cnt(LOG(Object.fromEntries(wds('2026-11-02', '2026-11-11').map(d => [d, null]))))), { ...full, days: N57 - 8 }); ok('正例：連續 8 個平日休市（年假）：合格', okd(x), x.p);
    // 待核期間：接下來幾天照樣從上次確認的那天核對，資料恢復就自己解除
    x = await first(up(only(1)), P59); await waited(x); const dd = async (d, L, o = {}, kv) => { if (kv) Object.assign(E.kv, kv); E.sent = []; await ing(E, '14:47', { raw: true, positions: [{ ...up({ lastDate: d, day: d, ...o }), ...cnt(L), pv: pvOf(E.kv.swing.positions[0]) }] }, d); return E.kv.swing.positions[0]; };
    let y = await dd(NEXT, [[NEXT, 't']]); ok('隔天還是只有一天的紀錄：天數、提醒、確認到哪一天都不變', y.days === 59 && y.expireTomorrow && y.dayOn === PREV && y.lastDate === NEXT && !!y.dchk, y);
    E.kv.runs = { L: [{ d: D, day: 'open', ask: {} }] }; y = await dd(NEXT, [...L60, [NEXT, 't']]); ok('資料恢復、對得上：自己解除，滿 60 天照規則提醒', !y.dchk && !y.dayOn && !y.dprop && y.days === 61 && y.expire && E.kv.swing.scan.okAt > 0 && /持有滿 60 天/.test(E.sent.join()), [y, E.sent]);
    // 重審：看過原本和這次的，按確認才換，留紀錄
    const review = async (o, p) => { x = await first(up(o), p); return (await call(E, '/swing/state', {}, at('14:50'))).j.positions[0]; }, press = (b, hm = '14:51') => call(E, '/swing/days', { body: { id: 'a', ...b } }, at(hm)), raw = () => JSON.stringify(E.kv.swing.positions);
    y = await review(S1[3][1], S1[3][2]); let b0 = raw(); ok('62-B3-3 網頁拿得到原本的、這次的和原因', y.days === 59 && y.dprop.days === 59 && y.dprop.unk === 1 && /以前算過的持有天數/.test(y.dchk), y);
    r = await press({ sig: 'x' }); ok('不是畫面上那一組：不存', r.status === 409 && raw() === b0, r.j); r = await press({}); ok('沒有帶看到的那一組：不存', r.status === 409 && raw() === b0, r.j); r = await press({ id: 'zz', sig: 'x' }); ok('找不到持倉：不存', r.status === 400 && raw() === b0);
    r = await call(E, '/swing/days', { headers: { 'X-Key': 'bad' }, body: { id: 'a', sig: JSON.stringify(y.dprop) } }, at('14:51')); ok('密碼不對：不存', r.status >= 400 && raw() === b0, r.status);
    r = await press({ sig: JSON.stringify(y.dprop) }); y = E.kv.swing.positions[0]; ok('按確認：換成這次的天數，待核拿掉，留下時間、原因、從幾天到幾天', r.status === 200 && y.days === 59 && y.unk === 1 && !y.dchk && !y.dprop && !y.dayOn && y.dok.from === 59 && y.dok.to === 59 && y.dok.was === '明天滿期' && y.dl.length === 71 && Object.keys(E.kv).some(k => k.startsWith('ed:') && E.kv[k].do === 'days'), y);
    await run(E, '14:53', '14:59'); ok('確認有存進去：不會說修改遺失', !E.sent.some(t => /修改可能沒有存/.test(t)) && !((E.kv.editLost || {}).L || []).length, E.sent);
    { const c = S1[3][1]; await ing(E, '14:58', { raw: true, positions: [{ ...up(c), pv: pvOf(E.kv.swing.positions[0]) }] }); y = E.kv.swing.positions[0]; ok('確認之後重掃，逐日紀錄一樣：合格，不再問', E.kv.swing.scan.okAt > 0 && !y.dchk && y.days === 59 && y.dok.to === 59, y); }
    E.kv.swing.positions[0].dok = undefined; delete E.kv.swing.positions[0].dok; E.sent = []; await run(E, '15:03', '15:04'); ok('確認被別的寫入蓋掉：會提醒「採用這次的天數」沒有存進去', E.sent.some(t => /採用這次的天數/.test(t)), E.sent);
    y = await review(only(1), P59); r = await press({ sig: 'null' }); ok('這次沒有可以採用的天數：按不下去', !y.dprop && r.status === 409 && E.kv.swing.positions[0].days === 59, y);
    y = await review(S1[3][1], S1[3][2]); E.kv.swing.positions[0].chk = 'jump'; E.kv.swing.positions[0].err = '測試'; r = await press({ sig: JSON.stringify(y.dprop) }); ok('同一檔還在先核對：天數先不能確認', r.status === 409 && !!E.kv.swing.positions[0].dchk, r.j);
    // 改買進日：不清掉原本的天數和提醒
    for (const [k, p, alarm] of [['明天滿 60 天', { ...P59 }, 'expireTomorrow'], ['已經滿 60 天', { ...P59, days: 60, expire: true, expireTomorrow: false }, 'expire']]) {
      E = env({ swing: { positions: [P(p)], closed: [], rev: 'r' } }); r = await call(E, '/swing/edit', { body: { id: 'a', date: '2026-12-01' } }, at('14:30')); y = E.kv.swing.positions[0]; ok(`62-B3-3 ${k}的改買進日：天數和提醒都留著，標待核`, y.date === '2026-12-01' && y.days === p.days && y[alarm] === true && y.dwas === '2026-09-30' && /買進日從 09\/30 改成 12\/01/.test(y.dchk), y);
      await ing(E, '14:47', { raw: true, positions: [{ ...up(cnt(LOG({}, '2026-12-01'))), pv: pvOf(y) }] }); y = E.kv.swing.positions[0]; ok(`${k}：重掃之後還是留著，附上新算的 16 天，不合格`, y.days === p.days && y[alarm] === true && y.dprop.days === 16 && /要你確認才換/.test(y.dchk) && !E.kv.swing.scan.okAt && /持有天數待核/.test(E.sent.join()) && !/要賣・全部賣/.test(E.sent.join()), [y, E.sent]);
      r = await press({ sig: JSON.stringify(y.dprop) }); y = E.kv.swing.positions[0]; ok(`${k}：你確認之後才換成 16 天，提醒解除`, r.status === 200 && y.days === 16 && !y.expire && !y.expireTomorrow && !y.dwas && !y.dchk && y.dok.to === 16, y);
    }
    E = env({ swing: { positions: [P(P59)], closed: [], rev: 'r' } }); for (const date of ['2026-12-01', '2026-09-30']) await call(E, '/swing/edit', { body: { id: 'a', date } }, at('14:30')); y = E.kv.swing.positions[0]; ok('改過去又改回來（舊的操作方式）：不會洗掉 59 天，仍待核', y.days === 59 && y.expireTomorrow && !y.dwas && /又改回來/.test(y.dchk), y);
    await ing(E, '14:47', { raw: true, positions: [{ ...up(cnt(L60)), pv: pvOf(y) }] }); y = E.kv.swing.positions[0]; ok('改回原本的日期、逐日紀錄對得上：自己解除，滿 60 天', !y.dchk && y.days === 60 && y.expire, y);
    E = env({ swing: { positions: [P({ adj: undefined, days: 1, lastDate: PREV, date: PREV })], closed: [], rev: 'r' } }); await call(E, '/swing/edit', { body: { id: 'a', date: '2026-12-01' } }, at('14:30')); y = E.kv.swing.positions[0]; ok('還沒算過天數的新持倉改買進日：不用確認', !y.dchk && y.date === '2026-12-01', y);
    // 盤中：天數待核的，不會因為凍結的 59 天加一天就叫賣；可能滿了才請核對
    const S2 = S, q = { days: 59, dchk: 'x', dayOn: PREV, lastDate: D, date: '2026-09-30' }; ok('天數待核：59 天加今天只說可能滿；已確認滿期的還是到期；改過買進日的滿期只請核對；離 60 天還遠的不吵', S2.dayCount(q, 60, 1) === 'maybe' && S2.dayCount({ ...q, expire: true }, 60) === 'due' && S2.dayCount({ ...q, expire: true, dwas: '2026-09-30' }, 60) === 'maybe' && S2.dayCount({ ...q, days: 20, date: '2026-11-20' }, 60, 1) === '' && S2.dayCount({ ...q, days: 20, date: '2026-11-20', dprop: { days: 60 } }, 60) === 'maybe' && S2.dayCount({ ...q, days: 50, dayOn: '2026-12-01' }, 60) === 'maybe' && S2.dayCount({ ...q, days: 40, dayOn: '2026-12-01' }, 60) === '');
    // 保護副本：補回時，補報的那天一樣要還有開市依據
    for (const [k, keep] of [['依據還在', true], ['依據沒了', false]]) { x = await first(Z({ ...cnt(LOG({ [D]: 'z' })), ...br(PREV) }), { ...full, days: N57 - 1, lastDate: F }, OPEN(PREV)); const s = E.kv.swing; s.positions = [x.was]; s.scan = { ...s.scan, miss: ['x'], rid: 'bad' }; delete s.scan.okAt; delete s.scan.pvs; if (!keep) delete E.kv.runs; let h; await go(E, at('14:52'), async () => { h = await W.healScan(E.env, at('14:52')); }); ok(`62-B3-2 用保護副本補回補報的跌破，${k}：${keep ? '補得回來' : '不補'}`, h === keep && !!E.kv.swing.positions[0].broke === keep, [h, E.kv.swing]); }
    const live = async (p, z, hms = ['13:15', '13:20', '13:21', '13:25']) => { E = env({ swing: { positions: [P({ ...P59, dchk: '測試原因', dayOn: PREV, ...p })], closed: [], rev: 'r' } }); E.rows = Q(z); for (const hm of hms) await go(E, at(hm), () => W.swingIntraday(E.env, at(hm))); return E.sent.join('\n'); };
    let lt = await live({}, 100); ok('盤中：待核的 59 天、今天有成交：只請核對一次，寫原因，不叫賣', E.sent.length === 1 && /持有天數待核，可能已經滿 60 天：測試原因。原本確認的是第 59 天/.test(lt) && !/掛零股限價賣出/.test(lt), E.sent);
    lt = await live({}, 85); ok('盤中：同一檔 13:20 真的跌破：照規則叫賣', /預估收盤跌破停損/.test(lt) && /掛零股限價賣出/.test(lt), E.sent);
    lt = await live({ days: 60, expire: true, expireTomorrow: false }, 100); ok('盤中：以前已經滿 60 天的照樣提醒', /今天滿 60 天/.test(lt), E.sent);
    lt = await live({ days: 60, expire: true, dwas: '2026-10-01' }, 100); ok('盤中：改過買進日的滿期只請核對', /持有天數待核/.test(lt) && !/掛零股限價賣出/.test(lt), E.sent);
    lt = await live({ days: 12, expireTomorrow: false, date: '2026-12-04' }, 100); ok('盤中：離 60 天還遠的待核不吵', !E.sent.length, E.sent);
    const morn = async p => { E = env({ swing: { scan: { date: PREV, made: `${PREV}T06:46:00.000Z`, market: { close: 1, date: PREV }, cands: [], buyOk: false }, positions: [P({ ...P59, dchk: '測試原因', dayOn: PREV, ...p })], closed: [], rev: 'r' } }); await go(E, at('08:36'), () => W.swingMorning(E.env, at('08:36'))); return E.sent.join('\n'); };
    lt = await morn({}); ok('開盤前：天數待核列出來，不列進賣出', /測試原因/.test(lt) && !/全部賣/.test(lt), lt); lt = await morn({ days: 60, expire: true }); ok('開盤前：以前已經滿 60 天的照樣列賣出', /全部賣/.test(lt) && /測試原因/.test(lt), lt); lt = await morn({ days: 60, expire: true, dwas: '2026-10-01' }); ok('開盤前：改過買進日的滿期不列賣出', !/全部賣/.test(lt) && /測試原因/.test(lt), lt);
    // ── 64：查過不等於休市、壞掉的舊紀錄、不完整的補報、改過資料的提案 ──
    const DL = (L, from = '2026-10-01', to = PREV) => from + ':' + wds(from, to).map(d => (L.find(e => e[0] === d) || [0, '-'])[1]).join(''), L6 = (o = {}) => L60.map(e => (e[0] in o ? [e[0], o[e[0]]] : e)).filter(e => e[1]);
    const EV = [['完全沒有紀錄', {}, 0, 0], ['有紀錄、查不到', { runs: { L: [{ d: PREV, day: 'unk', ask: {} }] } }, 0, 0], ['只有日期、沒寫狀態', { runs: { L: [{ d: PREV }] } }, 0, 0], ['你確認過休市', { runs: { L: [] }, runsOff: { [PREV]: 1 } }, 0, 1], ['查不到、但你確認過休市', { runs: { L: [{ d: PREV, day: 'unk', ask: {} }] }, runsOff: { [PREV]: 1 } }, 0, 1], ['有開市證據', OPEN(PREV), 1, 0], ['有開市證據，就算按過休市', { ...OPEN(PREV), runsOff: { [PREV]: 1 } }, 1, 0]], e1 = [];
    // 12/18 已經 58（明天會變 59）或 59（會變 60、叫賣），漏掃 12/21。那天寫進紀錄 / 省略，各配七種依據，有沒有逐日紀錄的舊持倉都測
    for (const [k, kv, inc, omit] of EV) for (const has of [1, 0]) for (const [n, from] of [[58, '2026-09-30'], [59, '2026-09-29']]) for (const old of [1, 0]) {
      const A = wds(from, D).map(d => [d, 't']), B = A.filter(e => has || e[0] !== PREV), good = has ? inc : omit; x = await first(up(cnt(B)), { date: from, days: n, skip: 0, unk: 0, expireTomorrow: n === 59, lastDate: F, ...(old ? { dl: DL(A, from, F) } : {}) }, kv);
      if (!(good ? okd(x) && !x.p.dchk && x.p.days === n + 1 + has && x.p.expire === (n + 1 + has >= 60) && act(x.t) === x.p.expire : await waited(x) && /12\/21/.test(x.p.dchk))) e1.push([k, has ? '寫進紀錄' : '省略', n, old, x.p, x.c.miss]);
    }
    ok('64-B3-1 漏掃的那天，7 種依據 × 寫進或省略 × 58、59 天 × 有沒有舊紀錄：有開市證據才能算、你確認過休市才能省略，其他都待核', !e1.length, e1);
    x = await first(up(cnt(L6({ [PREV]: null }))), { date: '2026-09-30', days: 58, skip: 0, unk: 0, lastDate: F }, EV[1][1]); ok('待核的說明寫得出怎麼解除', /到首頁的系統狀態按「確認休市」/.test(x.p.dchk), x.p.dchk);
    r = await call(E, '/swing/closed', { body: { date: PREV } }, at('14:50')); await ing(E, '14:52', { raw: true, positions: [{ ...up(cnt(L6({ [PREV]: null }))), pv: pvOf(E.kv.swing.positions[0]) }] }); y = E.kv.swing.positions[0]; ok('按過確認休市、重掃：自己核對通過，59 天', r.status === 200 && !y.dchk && y.days === 59 && y.expireTomorrow && E.kv.swing.scan.okAt > 0, y);
    // 第一次計算：每個平日都要有依據，不是只看滿不滿 60 天
    const fresh = { date: '2026-10-01', adj: undefined, days: 1, lastDate: '2026-10-01' }, all = wds('2026-10-02', PREV), but = (...d) => OPEN(...all.filter(e => !d.includes(e))), off = d => ({ ...but(d), runsOff: { [d]: 1 } }), e2 = [];
    for (const [k, o, kv, good, re] of [['每天都有依據', {}, but(), 1], ['12/21 你確認過休市、沒有寫', { [PREV]: null }, off(PREV), 1], ['12/21 你確認過休市、卻寫有成交', {}, off(PREV), 0, /12\/21 你確認過休市/], ['12/21 你確認過休市、卻寫零成交', { [PREV]: 'z' }, off(PREV), 0, /12\/21 你確認過休市/], ['12/21 只查過、沒有寫', { [PREV]: null }, { runs: { L: [...but(PREV).runs.L, { d: PREV, day: 'unk' }] } }, 0, /12\/21 沒有寫在/], ['12/21 只查過、寫有成交', {}, { runs: { L: [...but(PREV).runs.L, { d: PREV, day: 'unk' }] } }, 0, /12\/21 有沒有開市/],
      ['12/21 有開市、沒有寫', { [PREV]: null }, but(), 0, /12\/21 有開市/], ['完全沒有依據', {}, {}, 0, /10\/02 有沒有開市/], ['買進日零成交', { '2026-10-01': 'z' }, but(), 0, /買進日 10\/01 的紀錄是零成交/], ['買進日查不到', { '2026-10-01': 'u' }, but(), 0, /買進日 10\/01 的紀錄是不知道/], ['買進日是你確認過的休市日', {}, { ...but(), runsOff: { '2026-10-01': 1 } }, 0, /10\/01 你確認過休市/]]) { const c = cnt(LOG(o)); x = await first(up(c), fresh, kv); if (!(good ? okd(x) && !x.p.dchk && x.p.days === c.days : await waited(x) && re.test(x.p.dchk))) e2.push([k, x.p, x.c.miss]); }
    ok('64-B3-1 第一次計算 11 種（還沒滿 60 天）：每個平日都有依據、買進日真的有成交才直接採用', !e2.length, e2);
    x = await first(up({ ...cnt([[D, 't']]) }), { date: D, adj: undefined, days: 1, lastDate: D }); ok('正例：今天買、今天第一次掃描：不用確認', okd(x) && !x.p.dchk && x.p.days === 1, x.p);
    x = await first(up({ ...cnt([[PREV, 't'], [D, 't']]) }), { date: PREV, adj: undefined, days: 1, lastDate: PREV }); ok('正例：昨天買、今天第一次掃描：買進日就是那天有開市的依據', okd(x) && !x.p.dchk && x.p.days === 2, x.p);
    x = await first(up(cnt(LOG({ '2026-10-01': 'z' }))), { days: N57 - 1, skip: 1, unk: 0, dl: DL(LOG({ '2026-10-01': 'z' })) }); ok('正例：買進日零成交是你以前確認過的那一組：不再問', okd(x) && !x.p.dchk, x.p);
    // 舊紀錄壞掉：不能當成沒有
    const e3 = [], ok59 = DL(L60, '2026-09-30'), rp = (t, i, c) => t.slice(0, 11 + i) + c + t.slice(12 + i);
    for (const [k, p] of [['全部是零成交，跟 59 天矛盾', { dl: '2026-09-30:' + 'z'.repeat(59) }], ['其中一天改成零成交', { dl: rp(ok59, 5, 'z') }], ['其中一天改成不知道', { dl: rp(ok59, 5, 'u') }], ['其中一天不見', { dl: rp(ok59, 5, '-') }], ['買進日空白', { days: 58, expireTomorrow: false, dl: rp(ok59, 0, '-') }], ['少一個字', { dl: ok59.slice(0, -1) }], ['日期是別天', { dl: ok59.replace('09-30', '10-01') }], ['有看不懂的字', { dl: rp(ok59, 5, 'x') }], ['空的', { dl: '' }], ['不是文字', { dl: 5 }], ['null', { dl: null }],
      ['58／1／800', { days: 58, skip: 1, unk: 800, expireTomorrow: false }], ['58／1／800，紀錄是好的', { days: 58, skip: 1, unk: 800, expireTomorrow: false, dl: rp(ok59, 5, 'u') }], ['不知道比不算的多', { days: 58, skip: 0, unk: 1, expireTomorrow: false }], ['總數超過平日數', { days: 59, skip: 1 }], ['天數是小數', { days: 58.5 }], ['天數是 0', { days: 0 }], ['不算的是負數', { skip: -1 }]]) for (const last of [100, 80]) {
      x = await first({ ...up({ last }), ...cnt(L60) }, { ...P59, skip: 0, unk: 0, ...p }); if (!await waited(x) || x.p.dprop.days !== 60 || !/不能用/.test(x.p.dchk) || x.p.broke !== (last === 80)) e3.push([k, last, x.p, x.c.miss]); }
    ok('64-B3-2 存著的天數或逐日紀錄壞掉 18 種 × 收 100、收 80：留著原本的、待核，不會變成 60 天叫賣；今天真的跌破照樣提醒', !e3.length, e3);
    x = await first(up(cnt(L60)), { ...P59, skip: 0, unk: 0, dl: ok59 }); ok('正例：舊紀錄完整、對得上：滿 60 天', okd(x) && x.p.expire && act(x.t), x.p);
    x = await first(up(cnt(L60)), P59); ok('正例：真正的舊版持倉（沒有逐日紀錄、每天都有成交）：照相容的算法', okd(x) && x.p.expire && x.p.dl.length === 71, x.p);
    { x = await first(up(cnt(L60)), { ...P59, skip: 0, unk: 0, dl: '2026-09-30:' + 'z'.repeat(59) }); y = (await call(E, '/swing/state', {}, at('14:50'))).j.positions[0]; r = await press({ sig: JSON.stringify(y.dprop) }); y = E.kv.swing.positions[0]; ok('壞掉的舊紀錄：你看過、按確認之後換成好的', r.status === 200 && y.days === 60 && y.expire && y.dl.length === 71 && !y.dchk, y); }
    // 舊版只有總數：看不出日期有沒有對調
    const e4 = [], leg = { date: '2026-09-30', days: 58, skip: 1, unk: 0, expireTomorrow: false };
    for (const [k, o, p, kv, u, good, re] of [['不知道的那天換了日期、總數一樣', { [T10]: 'u' }, { ...leg, unk: 1 }, {}, {}, 0, /證據不足/], ['不知道的那天現在有成交', {}, { ...leg, unk: 1 }, {}, {}, 0, /證據不足/], ['不知道的那天現在是零成交', { [T10]: 'z' }, { ...leg, unk: 1 }, {}, {}, 0, /證據不足/], ['零成交的那天、總數一樣', { [T10]: 'z' }, leg, {}, {}, 0, /證據不足/], ['官方停牌、有日期可以核對', { [T10]: 'h' }, { ...leg, halts: [T10] }, {}, { halts: [T10] }, 1], ['每天都有成交，但有一天你確認過休市', {}, P59, { runs: { L: [] }, runsOff: { [T10]: 1 } }, {}, 0, /12\/10 你確認過休市/], ['少一天，那天有開市證據', { [T10]: null }, { ...leg, skip: 0 }, OPEN(T10), {}, 0, /12\/10 有開市/], ['少一天、總數對得上（以前的休市日）', { [T10]: null }, { ...leg, skip: 0 }, {}, {}, 1]]) { const c = cnt(L6(o)); x = await first({ ...up(c), ...u }, p, kv); if (!(good ? okd(x) && !x.p.dchk && x.p.days === c.days : await waited(x) && re.test(x.p.dchk))) e4.push([k, x.p, x.c.miss]); }
    ok('64-B3-2 舊版只有總數 8 種：每天有成交或官方停牌才直接接，其他寫證據不足、請你確認；外面的證據相反就擋', !e4.length, e4);
    // 補報歷史跌破：整段紀錄先過同一套核對
    const e5 = [], LZ = LOG({ [D]: 'z' }), late = { ...full, days: N57 - 1, lastDate: F }, zz = (c, o = {}) => Z({ ...c, ...br(PREV), ...o });
    for (const [k, u, p, kv, good] of [['完整、有開市依據', zz(cnt(LZ)), late, {}, 1], ['完整、有開市依據、有舊的逐日紀錄', zz(cnt(LZ)), { ...late, dl: DL(LOG(), '2026-10-01', F) }, {}, 1], ['只剩兩天', zz(cnt(LZ.slice(-2))), late], ['紀錄完整、天數寫 1', zz({ ...cnt(LZ), days: 1, skip: 0, expireTomorrow: false }), late], ['紀錄完整、不算的天數不對', zz({ ...cnt(LZ), skip: 5 }), late], ['紀錄完整、不知道的天數不對', zz({ ...cnt(LZ), unk: 1 }), late], ['中間少一天有開市的', zz(cnt(LZ.filter(e => e[0] !== T10))), late, OPEN(PREV, T10)], ['以前有成交的一天變零成交', zz(cnt(LOG({ [D]: 'z', [T10]: 'z' }))), late], ['有一天是你確認過的休市日', zz(cnt(LZ)), late, { ...OPEN(PREV), runsOff: { [T10]: 1 } }], ['存著的逐日紀錄壞掉', zz(cnt(LZ)), { ...late, dl: '2026-10-01:' + 'z'.repeat(N57 - 1) }], ['存著的天數不合法', zz(cnt(LZ)), { ...late, skip: 1, unk: 800 }], ['買進日改過、還沒確認', zz(cnt(LZ)), { ...late, dwas: '2026-09-30', dchk: 'x', dayOn: F }], ['還有一天沒有依據', zz(cnt(LZ)), { ...late, days: N57 - 2, lastDate: '2026-12-17' }], ['沒有寫跌破，其實收在停損上（會解除舊的跌破）', Z({ ...cnt(LZ.slice(-2)), lt: PREV, lp: 100 }), { ...late, last: 85, broke: true, brokeOn: F }]]) {
      x = await first(u, p, { ...OPEN(PREV), ...kv }); if (!(good ? okd(x) && x.p.brokeOn === PREV && act(x.t) : (p.broke ? x.p.broke && x.p.brokeOn === F && !!x.p.chk && !x.c.okAt && !E.kv['ok:' + D] : await kept(x)) && /補報的，逐日紀錄還不能用/.test(x.p.err))) e5.push([k, x.p, x.c.miss, x.t]); }
    ok('64-B3-3 補報昨天跌破 14 種：紀錄完整、總數對、每天有依據才建立歷史跌破；少一項就整列先核對，不叫賣，舊的跌破也不解除', !e5.length, e5);
    // 等確認的時候改了股數或成本：那一組不能再按，重掃才有新的
    for (const [k, b] of [['股數', { shares: 500 }], ['成本', { price: 98 }]]) {
      y = await review(S1[3][1], S1[3][2]); const sig = JSON.stringify(y.dprop); r = await call(E, '/swing/edit', { body: { id: 'a', ...b } }, at('14:52')); y = E.kv.swing.positions[0]; const g = !y.dprop && y.days === 59 && y.expireTomorrow && /持倉資料改過/.test(y.dchk); b0 = raw(); r = await press({ sig }, '14:53'); const h = r.status === 409 && raw() === b0;
      await ing(E, '14:55', { raw: true, positions: [{ ...up({ ...S1[3][1], ...(b.price ? { stop: 90, initStop: 88, pnlPct: 2.04 } : {}) }), pv: pvOf(y) }] }); y = E.kv.swing.positions[0]; const i = !!y.dprop && !!y.dchk; r = await press({ sig: JSON.stringify(y.dprop) }, '14:56'); ok(`等你確認的時候改了${k}：舊的那一組不能再按，天數和提醒不動；重掃之後按新的才換`, g && h && i && r.status === 200 && E.kv.swing.positions[0].unk === 1 && !E.kv.swing.positions[0].dchk, [g, h, i, r.j, E.kv.swing.positions[0]]);
    }
    y = await review(S1[3][1], S1[3][2]); await call(E, '/swing/edit', { body: { id: 'a', shares: 777 } }, at('14:52')); ok('存了但什麼都沒改：那一組還在', !!E.kv.swing.positions[0].dprop, E.kv.swing.positions[0]);
    // 副本、備份：新欄位都帶得到，寫法不對的不收
    { const c = (await load(['cleanData'])).cleanData, p = P({ dl: '2026-10-01:tz-u', dchk: 'a', dayOn: PREV, dwas: '2026-09-30', dprop: { on: D, days: 3, skip: 1, unk: 0, dl: 'x' }, dok: { at: '2026-12-22T00:00:00.000Z', why: 'w', from: 5, was: '', to: 3 } }), g = c({ positions: [p], closed: [] }).positions[0], h = c({ positions: [{ ...p, dl: '<b>', dchk: 5, dayOn: 'x', dwas: 1, dprop: { days: 'x' }, dok: {} }], closed: [] }).positions[0]; ok('備份帶得到新欄位，寫法不對的不帶', ['dl', 'dchk', 'dayOn', 'dwas', 'dprop', 'dok'].every(k => JSON.stringify(g[k]) === JSON.stringify(p[k]) && h[k] === undefined), [g, h]); }
    // 真正的掃描函式：每一種狀態的逐日紀錄，直接送進 Worker
    const { updatePos, parseDaily } = require('./scan.js'), ds = wds('2026-08-03', D).map(d => at('09:00', d));
    const real = async (over, p0, trd, halt, kv) => { const c = ds.map(t => { const d = new Date(t + 288e5).toISOString().slice(0, 10); return d in over ? over[d] : [100, 5e5]; }), q = parseDaily({ timestamp: ds.map(t => t / 1000), events: {}, indicators: { quote: [{ open: c.map(v => v[0]), high: c.map(v => v[0] + (v[1] ? 0.5 : 0)), low: c.map(v => v[0] - (v[1] ? 0.5 : 0)), close: c.map(v => v[0]), volume: c.map(v => v[1]) }], adjclose: [{ adjclose: c.map(v => v[0]) }] } }); const p = { date: '2026-10-01', ...p0 }; E = env({ swing: { positions: [P(p)], closed: [], rev: 'r' }, ...kv }); const was = E.kv.swing.positions[0], u = JSON.parse(JSON.stringify({ ...updatePos(was, q, ds.map(t => t - 9 * 36e5), !!halt, trd), day: D, pv: pvOf(was) })); await ing(E, '14:47', { raw: true, positions: [u] }); return { u, p: E.kv.swing.positions[0], c: E.kv.swing.scan, t: E.sent.join() }; };
    const st = (u, d) => ((u.log || []).find(e => e[0] === d) || [])[1];
    x = await real({ '2026-12-10': [100, null], '2026-12-11': [100, 0] }, { days: N57 - 2, skip: 2, unk: 1, dl: DL(LOG({ '2026-12-10': 'u', '2026-12-11': 'z' })) }, true); ok('真的掃描：有成交、零成交、沒有成交量都寫進逐日紀錄，Worker 對得起來', okd(x) && st(x.u, '2026-12-10') === 'u' && st(x.u, '2026-12-11') === 'z' && st(x.u, D) === 't' && x.u.log.length === N57 + 1 && x.p.unk === 1, [x.u, x.p, x.c.miss]);
    x = await real({ [F]: [92, 5e5], [PREV]: [85, 5e5], [D]: [85, 0] }, { last: 92, days: N57 - 1, skip: 1, zero: true, lt: F, lp: 92 }, false); ok('真的掃描：昨天當時確認零成交，後來變成收 85：先核對，不叫賣', !x.c.okAt && x.p.chk === 'data' && x.p.days === N57 - 1 && !act(x.t), [x.u, x.p, x.c.miss]);
    x = await real({}, { days: N57, halts: [D] }, true, false, HL(['9998'])); ok('真的掃描：今天的停牌只看今天的名單，不沿用持倉裡記的', okd(x) && x.u.halts === undefined && x.p.halts === undefined, [x.u, x.p, x.c.miss]);
    x = await real({ [PREV]: [100, 0], [D]: [100, 0] }, { days: N57 - 1, skip: 1, zero: true, lt: F, lp: 100, halts: [PREV] }, false); ok('真的掃描：昨天停牌、今天零成交', okd(x) && st(x.u, PREV) === 'h' && st(x.u, D) === 'z', [x.u, x.p, x.c.miss]);
  });

  await sec('58-B3-3 保護副本要整份對得起來', async () => {
    const seed = async (main, p = [P()]) => { E = env({ swing: { positions: p.map(x => ({ ...x })), closed: [], rev: 'r' } }); const q = p.length ? undefined : { positions: [], posN: 0 }; await ing(E, '14:47', q); E.sent = []; const s = E.kv.swing; s.positions = p.map(x => ({ ...x })); if (main) { s.scan = { ...s.scan, miss: ['名單不完整'], rid: 'bad' }; delete s.scan.okAt; delete s.scan.pvs; } else delete s.scan; };
    const heal = async (hm = '14:52', d = D) => { let h; await go(E, at(hm, d), async () => { h = await W.healScan(E.env, at(hm, d)); }); return h; };
    const sum = async k => { k.sum = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([k.day, k.okAt, k.at, k.rid, k.pvs, k.body])))).toString('hex'); };
    const prev = k => { k.body.date = PREV; k.body.made = new Date(at('14:46', PREV)).toISOString(); k.body.market.date = PREV; for (const m of ['tse', 'otc']) k.body.universe.mk[m].date = PREV; Object.assign(k.body.positions[0], { lastDate: PREV, day: PREV, days: 10 }); };
    const C = [['外層版本不符、內層寫跌破', k => { k.pvs = { a: '別的' }; Object.assign(k.body.positions[0], { last: 82, broke: true, brokeOn: D, pnlPct: -18 }); }], ['內層版本不符', k => { k.body.positions[0].pv = '別的'; }], ['內外層一起換成別的版本', k => { k.pvs.a = k.body.positions[0].pv = '別的'; }], ['整份內容是前一天的', prev], ['副本寫的日子是前一天', k => { k.day = PREV; }], ['合格時間是前一天', k => { k.okAt -= 864e5; k.at -= 864e5; }], ['合格時間是未來', k => { k.at = k.okAt = at('16:00'); }], ['合格時間是文字', k => { k.okAt = String(k.okAt); }], ['算好的時間比存的時間晚', k => { k.body.made = new Date(at('15:30')).toISOString(); }], ['結果編號不見', k => { delete k.rid; }], ['多一筆版本', k => { k.pvs.b = 'x'; }], ['少一筆版本', k => { k.pvs = {}; }], ['大盤日期不同', k => { k.body.market.date = PREV; }], ['舊格式', k => { delete k.body.fmt; }], ['舊的副本格式', k => { delete k.v; }], ['整份只剩內容', k => { for (const x of Object.keys(k)) if (x !== 'body') delete k[x]; }]];
    const f = []; for (const main of [true, false]) for (const [name, g] of C) for (const re of [false, true]) { await seed(main); const k = E.kv['ok:' + D]; g(k); if (re) await sum(k); const b = JSON.stringify(E.kv.swing), h = await heal(), st = (await call(E, '/swing/state', {}, at('14:53'))).j; if (h !== false || JSON.stringify(E.kv.swing) !== b || st.okNow || E.sent.length) f.push([name, main, re, h]); }
    ok(`${C.length} 種對不起來的副本 × 有沒有今天的主結果 × 檢查碼有沒有重算：都不補、不寫、不掛舊時間`, !f.length, f);
    await seed(true); E.kv['ok:' + D].body.positions[0].last = 99; ok('內容只改一個數字、檢查碼沒跟著改：不補', await heal() === false);
    for (const main of [true, false]) { await seed(main); const o = E.kv['ok:' + D].okAt; ok(`正例：副本完整，${main ? '有' : '沒有'}今天的主結果：補得回來，合格時間是原本那次`, await heal() === true && E.kv.swing.scan.okAt === o && E.kv.swing.scan.date === D && E.kv.swing.positions[0].lastDate === D, E.kv.swing);
      await seed(main, []); ok(`正例：0 筆持倉，${main ? '有' : '沒有'}主結果`, await heal() === true && E.kv.swing.scan.okAt > 0, E.kv.swing.scan);
      await seed(main); E.kv.swing.positions.push(P({ id: 'b', code: '8888' })); ok(`後來多買一檔，${main ? '有' : '沒有'}主結果：不補`, await heal() === false && E.kv.swing.positions.every(p => p.lastDate === PREV)); await seed(main); E.kv.swing.positions = []; ok(`後來賣光，${main ? '有' : '沒有'}主結果：不補，等重新掃描`, await heal() === false); }
    await seed(true); E.kv.swing.positions[0].rs = 'L1'; E.kv.swing.positions[0].chk = 'restored'; ok('持倉是還原後的版本：不補', await heal() === false && E.kv.swing.positions[0].chk === 'restored');
    for (const main of [true, false]) { await seed(main); Object.assign(E.kv.swing.positions[0], { stop: 97, trailOn: true }); ok(`副本完整、版本也對，但現在的停損線已經比較高，${main ? '有' : '沒有'}主結果：重新審不過，不補`, await heal() === false && E.kv.swing.positions[0].stop === 97 && !E.kv.swing.positions[0].chk, E.kv.swing); }
    await seed(false); ok('隔天看不到今天的副本：不會把昨天的補成今天', await heal('14:52', NEXT) === false && !E.kv.swing.scan); await seed(false); E.kv['ok:' + NEXT] = E.kv['ok:' + D]; ok('昨天的副本放在今天的名稱底下：不補', await heal('14:52', NEXT) === false && !E.kv.swing.scan);
    // 壞掉的副本也不能擋住後來的結果、或把舊時間借給它
    await seed(false); E.kv['ok:' + D].body.positions[0].last = 99; await ing(E, '14:55'); ok('副本壞掉、新的合格結果進來：時間用這一次的', E.kv.swing.scan.okAt === at('14:55'), E.kv.swing.scan); await seed(false); E.kv['ok:' + D].body.positions[0].last = 99; r = await ing(E, '14:55', { partial: ['上櫃'] }); ok('副本壞掉、缺資料的進來：照存成缺資料，不會被壞副本擋掉', r.status === 200 && !E.kv.swing.scan.okAt, r.j);
    // 補回之後：現在的資格和當時的準時成績分開
    E = env(); await ing(E, '14:47'); await run(E, '14:47', '14:49'); const ok1 = rec(E).ok; await call(E, '/swing/edit', { body: { id: 'a', shares: 500 } }, at('14:50')); await run(E, '14:51', '14:58'); r = (await call(E, '/swing/state', {}, at('14:59'))).j; ok('送到之後持倉改過：準時成績留著，現在不合格，副本也不補', rec(E).ok === ok1 && ok1 > 0 && r.okNow === false && r.positions[0].shares === 500, [rec(E), r.okNow]);
    await seed(true); await heal(); r = (await call(E, '/swing/state', {}, at('14:54'))).j; ok('補回之後網頁看得到副本還在', r.okNow && r.okCopy === true, [r.okNow, r.okCopy]);
  });

  await sec('58-B3-4 誤按休市', async () => {
    const man = (o = {}, kv = {}) => env({ runsOff: { [D]: at('10:02') }, ...kv }, { t00: null, ...o }), src = async (hm, fresh = false, d = D) => { let s; await go(E, at(hm, d), async () => { s = await W.sourceState(E.env, at(hm, d), fresh); }); return s; };
    E = man(); let a = await src('13:26'); ok('58 的反例：主要來源空白、第二個來源有今天：13:26 判定有開盤，不是休市', a === 'open' && E.kv.mkt.open === true, [a, E.kv.mkt]);
    E = man(); await run(E, '14:40', '14:41'); ok('14:40 照樣叫掃描，紀錄寫有開盤，留下更正', E.ask.length === 1 && rec(E).day === 'open' && rec(E).over.man === at('10:02') && rec(E).over.at === at('14:40'), [E.ask.length, rec(E)]);
    await run(E, '14:42', '15:14'); ok('15:00 再叫一次、15:10 照發警告', E.ask.length === 2 && E.sent.length === 1 && !/休市/.test(E.sent[0]), [E.ask.length, E.sent]); r = (await call(E, '/swing/state', {}, at('15:16'))).j; ok('成績：算開盤日，不會被拿出分母', S.runScore(r.runs, at('16:00')).open === 1 && S.runScore(r.runs, at('16:00')).n === 1, r.runs);
    E = man({ open: false, t00: D }); await run(E, '14:40', '14:41'); ok('第二個來源停在昨天、證交所指數有今天：一樣算有開盤', E.ask.length === 1 && rec(E).day === 'open', rec(E));
    let later = false; E = man({ open: false, t00: PREV }); const up0 = E.up; E.up = async (u, q) => (later && /TWII/.test(u) ? new Response(JSON.stringify({ chart: { result: [{ timestamp: [at('09:00') / 1000], indicators: { quote: [{ close: [100] }] } }] } })) : up0(u, q)); await run(E, '14:40', '14:50'); const n0 = E.ask.length; later = true; await run(E, '15:00', '15:01'); ok('兩個來源都停在昨天先安靜；15:00 恢復看到今天：馬上改回開盤並叫掃描', n0 === 0 && E.ask.length === 1 && rec(E).day === 'open' && !!rec(E).over, [n0, E.ask.length, rec(E)]);
    E = man({ open: false, t00: PREV }); a = await src('13:26'); await run(E, '14:40', '15:14'); ok('正例：人工確認、兩個來源都沒有今天：安靜，不叫不警告', a === 'shut' && !E.ask.length && !E.sent.length && !rec(E).over, [a, E.ask.length, E.sent]);
    E = man({ open: null }); ok('人工確認、第二個來源查不到：沒有反證，照確認的安靜', await src('13:26') === 'shut'); E = env({}, { open: null, t00: null }); ok('沒有確認過、查不到：不知道', await src('13:26') === 'unknown');
    E = env({ runsOff: { [PREV]: at('10:02', PREV) } }, { open: false, t00: PREV }); ok('確認的是昨天：今天還是不知道', await src('13:26') === 'unknown'); await run(E, '15:10', '15:14'); ok('確認的是昨天：今天照警告', E.sent.length === 1, E.sent);
    E = man({ open: false }); const g0 = E.env.KV.get; E.env.KV.get = async (k, t) => { if (k === 'runsOff') throw new Error('KV GET failed'); return g0(k, t); }; ok('確認紀錄讀不到：不知道，不當成休市', await src('13:26') === 'unknown');
    E = man({ open: false, t00: PREV }); await ing(E, '14:47'); a = await src('14:50'); await run(E, '14:50', '14:51'); ok('今天的掃描結果到了：本身就是開盤證據', a === 'open' && rec(E).day === 'open' && !!rec(E).over, [a, rec(E)]);
    E = env({}, { open: true, t00: null }); r = await call(E, '/swing/closed', { body: { date: D } }, at('10:02')); ok('按下去的當下就查得到今天開盤：不讓標', r.status === 409 && !E.kv.runsOff, r.j); E = env({}, { open: false, t00: PREV }); r = await call(E, '/swing/closed', { body: { date: D } }, at('10:02')); ok('正例：真的查不到今天的：可以標', r.status === 200 && E.kv.runsOff[D] === at('10:02'), r.j);
    // 盤中掛單表和波段盤中：誤按之後照常待核，不會整天安靜
    E = man({}, { orders: { date: D, set: new Date(at('08:00')).toISOString(), rows: [{ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: 95, stopBy: 'close' }] } }); E.rows = []; for (let t = at('13:20'); t < at('13:42'); t += 60000) await go(E, t, () => W.ordersWatch(E.env, t).catch(() => {})); ok('誤按、行情整片空白但有開盤：掛單表照發待核，不叫賣', E.sent.length > 0 && !E.sent.some(t => /🔴|全部賣/.test(t)), E.sent);
  });

  await sec('58 §4 掃描和 Worker 版本不同時', async () => {
    const F = []; for (const fmt of [undefined, 1, 2, 4, '3', null]) { E = env({}, {}); await ing(E, '14:42'); const b = JSON.stringify(E.kv.swing); r = await ing(E, '14:47', { fmt, raw: true, positions: [up({ pv: PV, last: 85 })] }); if (r.status !== 409 || !r.j.old || JSON.stringify(E.kv.swing) !== b || E.sent.length !== 1) F.push([fmt, r.status, r.j]); } ok('舊格式、新格式、寫法不對的掃描（6 種）：整份不收，持倉、結果、推播都不動', !F.length, F);
    E = env(); r = await ing(E, '14:47', { fmt: undefined, raw: true, positions: [{ ...up({ last: 80 }), pv: undefined }] }); ok('舊掃描第一次送到新 Worker：不寫持倉、不叫賣', r.status === 409 && !E.kv.swing.scan && E.kv.swing.positions[0].last === 100 && !E.sent.length, [r.j, E.kv.swing]);
    await run(E, '14:48', '15:12'); ok('15:10 的警告寫明是版本對不上', E.sent.length === 1 && /版本對不上/.test(E.sent[0]) && rec(E).old === 1, E.sent); await ing(E, '15:13'); await run(E, '15:13', '15:14'); ok('換成同一版之後：照常合格，版本的警告消掉', E.kv.swing.scan.okAt > 0 && !rec(E).old, rec(E));
    r = (await call(E, '/swing/state', {}, at('15:16'))).j; ok('Worker 會告訴掃描程式它收哪一種格式', r.scanFmt === S.SCAN_FMT);
  });

  await sec('56-B3-1、B3-2 補回之前重新審、現在還合不合格', async () => {
    const put = (E, f) => { f(E.kv.swing); };
    // 合格副本是 A（777 股），現在主要的那份是 A（888 股）加上新的 B，而且缺資料
    const seed = async () => { E = env(); await ing(E, '14:47'); E.sent = []; put(E, s => { s.positions[0].shares = 888; s.positions.push(P({ id: 'b', code: '8888', name: '乙' })); s.scan = { ...s.scan, miss: ['名單不完整'], rid: 'bad' }; delete s.scan.okAt; delete s.scan.pvs; }); };
    await seed(); const b0 = JSON.stringify(E.kv.swing); let h; await go(E, at('14:52'), async () => { h = await W.healScan(E.env, at('14:52')); }); ok('56 的反例：持倉已經換成 A 888 股加 B：不補、不掛舊的合格時間、原本的內容不動', h === false && JSON.stringify(E.kv.swing) === b0, [h, E.kv.swing]);
    await run(E, '15:00', '15:01'); ok('而且會再叫一次掃描', E.ask.length === 1, E.ask);
    await seed(); put(E, s => { s.scan = null; }); await go(E, at('14:52'), async () => { h = await W.healScan(E.env, at('14:52')); }); ok('主要那份完全沒有今天的結果、持倉又改過：什麼都不寫，等重新掃描', h === false && !E.kv.swing.scan && E.kv.swing.positions[0].shares === 888 && E.kv.swing.positions.every(p => !p.chk && p.lastDate !== undefined), E.kv.swing);
    E = env({ swing: { positions: [], closed: [], rev: 'r' } }); await ing(E, '14:47', { positions: [], posN: 0 }); put(E, s => { s.scan = { ...s.scan, miss: ['x'] }; delete s.scan.okAt; }); await go(E, at('14:52'), async () => { h = await W.healScan(E.env, at('14:52')); }); ok('正例：0 筆持倉、條件都還在：補得回來', h === true && E.kv.swing.scan.okAt === at('14:47'), E.kv.swing.scan);
    // 合格、送出之後持倉又改過
    E = env(); await ing(E, '14:47'); await run(E, '14:47', '14:50'); await call(E, '/swing/edit', { body: { id: 'a', shares: 500 } }, at('14:52')); await run(E, '14:55', '15:02'); r = await call(E, '/swing/state', {}, at('15:03'));
    ok('合格之後改過持倉：成績保留當時那一版，但現在不算合格，會再叫掃描', rec(E).ok === at('14:47') && rec(E).okv && r.j.okNow === false && E.ask.length === 1, [rec(E), r.j.okNow, E.ask.length]);
    const pv = r.j.positions[0].pv, k0 = E.sent.length; await ing(E, '15:04', { positions: [up({ pv })] }); r = await call(E, '/swing/state', {}, at('15:05')); ok('重新算好：現在又合格，是新的版本；收盤整理不重複送', r.j.okNow === true && r.j.scan.rid !== rec(E).okv && E.sent.length === k0, [r.j.okNow, E.sent]);
    E = env(); await ing(E, '14:47'); await call(E, '/swing/sell', { body: { id: 'a', price: 101, date: D } }, at('14:52')); r = await call(E, '/swing/state', {}, at('14:53')); ok('只是賣掉：剩下的照樣合格', r.j.okNow === true, r.j.scan);
    E = env(); E.tg = 'fail'; await ing(E, '14:47'); await call(E, '/swing/edit', { body: { id: 'a', shares: 500 } }, at('14:48')); E.tg = 'ok'; await run(E, '14:50', '15:05'); ok('還沒送出就改過持倉：補送的那一則寫缺資料，不算合格', E.sent.some(t => /結果：⚠️ 缺資料（算好之後持倉有改過/.test(t)) && !E.sent.some(t => /✅ 合格/.test(t)) && !rec(E).ok, [E.sent, rec(E)]);
    E = env(); await ing(E, '14:47'); await call(E, '/swing/edit', { body: { id: 'a', shares: 500 } }, at('14:52')); r = await ing(E, '14:55', { partial: ['上櫃'], positions: [up({ pv: [P().date, 100, 500, 4, '', ''].join('|') })] }); ok('舊的合格版本已經對不上：不能拿來擋新的結果', r.status === 200 && r.j.saved, r.j);
    // 保護副本寫不進去
    E = env(); E.putFail = k => /^ok:/.test(k); await ing(E, '14:47'); r = await call(E, '/swing/state', {}, at('14:48')); ok('保護副本一直寫不進去：試 3 次，網頁拿得到「沒有副本」，收盤整理照送', E.n['ok:' + D] === 3 && r.j.okCopy === false && E.sent.length === 1, [E.n, r.j.okCopy]);
    E = env(); E.putFail = (k, n) => /^ok:/.test(k) && n < 3; await ing(E, '14:47'); r = await call(E, '/swing/state', {}, at('14:48')); ok('第 3 次寫成功：有副本', r.j.okCopy === true, r.j.okCopy);
  });

  await sec('休市日不再送整排沒有價格的推播', async () => {
    const row = { code: '9999', name: '測試', b1: 104, b2: null, keep: null, stop: 95, stopBy: '1h' }, O = { date: D, set: `${D}T00:00:00.000Z`, rows: [row, { ...row, code: '8888', name: '乙' }] }, yq = c => ({ c, z: '100', y: '100', u: '110', w: '90', h: '101', l: '99', v: '500', tlong: String(at('13:30', PREV)) });
    const day = async (kv, o = {}) => { E = env({ orders: O, ...kv }, { open: false, ...o }); E.rows = [{ c: 't00', z: '1', tlong: String(at('13:30', PREV)) }, yq('9999'), yq('8888')]; for (let t = at('09:00'); t < at('14:00'); t += 60000) await go(E, t, async () => { for (const f of [W.ordersWatch, W.runCheck, W.swingIntraday]) await f(E.env, t).catch(() => {}); }); return E.sent; };
    let L = await day({}); const sum = t => /收盤對照掛單表/.test(t); ok('行情整天停在昨天、你還沒確認休市：不送整排沒有價格的收盤對照；每一種提醒最多講一次，寫明可能休市', !L.some(sum) && L.length > 0 && L.length <= 3 && L.every(t => /休市/.test(t)) && L.some(t => /確認休市/.test(t)), L);
    L = await day({ runsOff: { [D]: at('08:30') } }); ok('你確認過今天休市：整天安靜', L.length === 0, L);
    L = await day({ runsOff: { [PREV]: at('08:30') } }); ok('確認的是別天：今天照樣提醒，不當成休市', L.length > 0, L);
    E = null; const bad = env({ orders: O, runsOff: { [D]: 1 } }, { open: false }); E = bad; E.rows = [yq('9999'), yq('8888')]; const g0 = E.env.KV.get; E.env.KV.get = async (k, t) => { if (k === 'runsOff') throw new Error('KV GET failed'); return g0(k, t); }; for (let t = at('13:20'); t < at('13:40'); t += 60000) await go(E, t, () => W.ordersWatch(E.env, t).catch(() => {})); ok('休市確認讀不到：當成不知道，照樣提醒', E.sent.length === 1 && /休市/.test(E.sent[0]), E.sent);
    E = env({ orders: O, runsOff: { [D]: 1 } }, { open: true }); E.rows = ['9999', '8888'].map(c => ({ ...yq(c), z: '94', l: '94', tlong: String(at('13:30')) })); for (let t = at('13:32'); t < at('13:40'); t += 60000) await go(E, t, () => W.ordersWatch(E.env, t)); ok('誤按休市、但看到今天的成交：照開盤處理，收盤對照有價格', E.sent.length === 1 && sum(E.sent[0]) && /收 94/.test(E.sent[0]), E.sent);
  });

  await sec('54-B3-2 兩個成績照平台真正接受的時間、綁結果版本', async () => {
    const sc = () => S.runScore(E.kv.runs.L, at('16:00'));
    E = env(); E.tg = 'fail'; await ing(E, '15:14'); await run(E, '15:14', '15:15'); E.tg = 'ok'; await run(E, '15:16', '15:25'); ok('15:14 算好、15:15 之後平台才接受：算好有記，兩個成績都不算準時', rec(E).calc === at('15:14') && rec(E).ok >= at('15:16') && sc().ok === 0 && sc().told === 0, [rec(E), sc(), E.sent]);
    E = env(); E.slow = 5000; await call(E, '/swing/ingest', { body: body({ made: new Date(at('15:14')).toISOString() }) }, at('15:14') + 59000); await run(E, '15:15', '15:16'); ok('15:14:59 開始送、15:15:04 平台才回覆：不算準時', rec(E).ok === at('15:15') + 4000 && sc().ok === 0 && sc().told === 0, [rec(E), E.kv.swingPush]);
    E = env(); E.slow = 5000; await call(E, '/swing/ingest', { body: body({ made: new Date(at('15:14')).toISOString() }) }, at('15:14') + 50000); await run(E, '15:15', '15:16'); ok('正例：15:14:50 開始、15:14:55 接受：算準時', rec(E).ok === at('15:14') + 55000 && sc().ok === 1 && sc().told === 1, rec(E));
    E = env(); await run(E, '15:10', '15:11'); await ing(E, '15:13', { partial: ['上櫃'] }); await run(E, '15:13', '15:14'); ok('先發延遲警告、再來缺資料的：有明確通知，但不算合格', rec(E).kind === 'warn' && sc().told === 1 && sc().ok === 0 && !rec(E).ok, rec(E));
    E = env(); E.tg = 'fail'; await ing(E, '14:47', { partial: ['上櫃'] }); await run(E, '14:50', '15:09'); E.sent = []; E.kv.swingPush.tries = 6; E.tg = 'ok'; await run(E, '15:10', '15:14'); ok('有缺資料的結果、但推播一直沒成功：15:10 照樣發警告，寫明存好了但沒送到', E.sent.length === 1 && /收盤結果：延遲/.test(E.sent[0]) && /已經存好（缺資料：名單不完整）/.test(E.sent[0]) && /沒有送成功/.test(E.sent[0]) && rec(E).kind === 'warn', [E.sent, rec(E)]);
    E = env(); E.tg = ['timeout', 'timeout']; await ing(E, '15:05'); E.tg = ['timeout']; await run(E, '15:07', '15:09'); E.tg = 'ok'; E.sent = []; await run(E, '15:10', '15:14'); ok('合格的推播結果不明：不算送到，15:10 警告寫「不確定」，不重複叫賣', E.sent.some(x => /不確定收盤報告有沒有送到/.test(x)) && !E.sent.some(x => /要賣・全部賣/.test(x)) && !rec(E).ok && sc().ok === 0, [E.sent, rec(E)]);
    E = env(); E.putFail = (k, n, v) => k === 'swingPush' && /"sent"/.test(v || ''); await ing(E, '14:47'); E.putFail = null; await run(E, '14:48', '15:09'); ok('平台接受了、但紀錄寫不進去：當成不明，不算準時合格', !rec(E).ok, [rec(E), E.kv.swingPush]); await run(E, '15:10', '15:14'); ok('而且會補警告，不會無聲', E.sent.some(x => /收盤結果：延遲/.test(x)), E.sent);
    E = env(); await ing(E, '14:46', { partial: ['上櫃'] }); await ing(E, '14:50'); await run(E, '14:51', '15:12'); ok('更正送到了：合格的成績用更正那一則的時間和版本', rec(E).ok === at('14:50') && rec(E).okv === E.kv.swing.scan.rid && rec(E).told === at('14:46') && rec(E).kind === 'miss' && !rec(E).warn && sc().ok === 1, [rec(E), E.kv.fixPush]);
    ok('更正那一則提醒不要重複掛單', /已經照著掛過的單，不要再掛一次/.test(E.sent[1]), E.sent); await ing(E, '15:12'); await run(E, '15:13', '15:30'); ok('補齊後又來新的合格版：更正不重送', E.sent.length === 2, E.sent);
    E = env(); E.tg = 'fail'; await ing(E, '14:46', { partial: ['x'] }); E.kv.swingPush.tries = 6; await run(E, '14:52', '14:52'); const c0 = E.calls; E.tg = 'ok'; await ing(E, '14:55'); ok('缺資料那一版明確失敗、試到上限：換了合格的新版可以重新送', c0 > 0 && E.sent.length === 1 && /✅ 合格完成/.test(E.sent[0]) && E.kv.swingPush.q === 1, [E.sent, E.kv.swingPush]);
    E = env(); E.kv.swingPush = { id: D, status: 'unknown', unsure: at('14:46'), extra: 1, tries: 6, first: at('14:46'), at: at('14:46'), ver: 'old', q: 0 }; await ing(E, '14:55'); ok('前一版不知道有沒有送到、額度用完：換版本也不重新送', !E.sent.length, E.sent);
  });

  await sec('54-B3-3 不能確認的日子', async () => {
    const shut = { open: false, t00: PREV };
    E = env({}, shut); await run(E, '14:40', '15:14'); const told = rec(E).told; r = await call(E, '/swing/state', {}, at('15:30')); ok('網頁拿得到：今天不能確認', r.j.runs[0].day === 'unk' && !r.j.runs[0].man, r.j.runs);
    r = await call(E, '/swing/closed', { body: { date: D } }, at('15:31')); ok('人工確認休市：分母拿掉，原本的警告紀錄還在', S.runScore(r.j.runs, at('16:00')).n === 0 && r.j.runs[0].told === told && r.j.runs[0].man === at('15:31') && E.kv.runs.L[0].told === told, r.j.runs);
    await ing(E, '16:00'); await run(E, '16:00', '16:05'); r = await call(E, '/swing/state', {}, at('16:06')); ok('之後證明有開盤：以開盤為準，回到分母，人工確認的紀錄也留著', S.runScore(r.j.runs, at('16:06')).open === 1 && r.j.runs[0].man > 0 && r.j.runs[0].told === told, r.j.runs);
    r = await call(E, '/swing/closed', { body: { date: D } }, at('16:10')); ok('已經有開盤資料的那天：不能標成休市', r.status === 409 && /有開盤的資料/.test(r.j.error), r.j);
    const bads = []; for (const date of ['2026-12-19', NEXT, 'x', '2026-02-30', '2026-01-05', undefined]) { r = await call(E, '/swing/closed', { body: { date } }, at('16:10')); if (r.status !== 400) bads.push(date); } ok('週末、未來、亂寫、太久以前：不收', !bads.length, bads);
    r = await call(E, '/swing/closed', { body: { date: PREV }, headers: { 'X-Key': 'bad' } }, at('16:10')); ok('密碼不對：不能標', r.status === 401 || r.status === 403, r.status);
    E = env({ runsOff: { [D]: at('10:00') } }, shut); await run(E, '14:40', '15:14'); ok('當天早上就確認休市、也沒有開盤證據：不叫掃描、不發警告', !E.ask.length && !E.sent.length, [E.ask, E.sent]);
    E = env({ runsOff: { [D]: at('10:00') }, mkt: { day: D, open: true } }, shut); await run(E, '14:40', '15:14'); ok('確認過休市、但早上看到今天的成交：以成交為準，照叫照警告', E.ask.length === 2 && E.sent.length === 1 && rec(E).day === 'open', [E.ask.length, E.sent, rec(E)]);
    E = env({}, shut); await run(E, '14:40', '15:14'); E.kv.runs.L[0].d === D && (E.up = async u => { if (/TWII/.test(u)) return new Response(JSON.stringify({ chart: { result: [{ timestamp: [at('09:00') / 1000, at('09:00', NEXT) / 1000], indicators: { quote: [{ close: [100, 101] }] } }] } })); if (/dispatches/.test(u)) return new Response(null, { status: 204 }); throw new Error('x'); }); const was = { ...rec(E) }; await run(E, '14:40', '14:41', NEXT);
    ok('隔天日線證明昨天有開盤：改成有開盤、記下何時憑什麼改的，昨天的警告時間不動', rec(E).day === 'open' && rec(E).fixed.by === 'daily' && rec(E).told === was.told && rec(E).warn === 1, rec(E));
    E = env({}, shut); await run(E, '14:40', '15:14'); await run(E, '14:40', '14:41', NEXT); ok('隔天還是沒有那天的日線：繼續不能確認，不會自動當成休市', rec(E).day === 'unk', rec(E));
  });

  await sec('54-B3-4 同時寫入', async () => {
    // 在 E 第一次要寫 key 的那一刻，先讓另一個請求整個跑完（兩個請求都讀到舊的，後寫的蓋掉先寫的）
    const cut = (E, key, f) => { const put = E.env.KV.put; let on = true; E.env.KV.put = async (k, ...a) => { if (on && k === key) { on = false; await f(); } return put(k, ...a); }; };
    const raw = (E, p, b) => W.default.fetch(new Request('https://w.example' + p, { method: 'POST', headers: { 'X-Key': 'k' }, body: JSON.stringify(b) }), E.env, {});
    const good = () => fullScan(body({ made: new Date(at('14:47') - 5000).toISOString() }), [P()]), part = () => body({ made: new Date(at('14:47') - 4000).toISOString(), partial: ['上櫃'], positions: [{ id: 'a', code: '9999', chk: 'data', err: 'x', day: D, pv: PV }] });
    E = env(); cut(E, 'swing', () => raw(E, '/swing/ingest', good())); await call(E, '/swing/ingest', { body: part() }, at('14:47')); ok('兩個請求都讀到舊的、缺資料的後寫：主要那份真的會被蓋掉（KV 沒有鎖）', !E.kv.swing.scan.okAt && E.kv['ok:' + D].okAt === at('14:47'), E.kv.swing.scan);
    await run(E, '14:48', '14:51'); ok('幾分鐘內用合格的保護副本補回來，停損線也補回來', E.kv.swing.scan.okAt === at('14:47') && !E.kv.swing.scan.partial && E.kv.swing.positions[0].lastDate === D && !E.kv.swing.positions[0].chk, E.kv.swing); const n1 = E.n.swing; await run(E, '14:52', '15:14'); ok('補一次就好，不會一直寫；也沒有第二則收盤整理', E.n.swing === n1 && E.sent.length === 1 && /✅/.test(E.sent[0]), [E.n.swing, n1, E.sent]);
    E = env(); cut(E, 'swing', () => raw(E, '/swing/ingest', part())); await call(E, '/swing/ingest', { body: good() }, at('14:47')); await run(E, '14:48', '15:14'); ok('反過來，合格的後寫：留下合格的，補一則更正', E.kv.swing.scan.okAt === at('14:47') && E.sent.length === 2 && /⚠️ 缺資料/.test(E.sent[0]) && /^🔄 更正/.test(E.sent[1]), E.sent);
    E = env(); cut(E, 'swing', () => raw(E, '/swing/ingest', good())); await call(E, '/swing/ingest', { body: part() }, at('14:47')); r = await ing(E, '14:48', { partial: ['x'] }); ok('被蓋掉的那幾分鐘，又來缺資料的：看保護副本就擋掉', r.status === 409 && r.j.kept, r.j);
    // 網頁和掃描同時存
    E = env(); cut(E, 'swing', () => raw(E, '/swing/sell', { id: 'a', price: 101, date: D })); await call(E, '/swing/ingest', { body: good() }, at('14:47')); ok('按「已賣」的同時掃描在存：「已賣」真的會被蓋掉', E.kv.swing.positions.length === 1 && !E.kv.swing.closed.length); E.sent = [];
    await run(E, '14:48', '14:53'); ok('5 分鐘左右推播請你重新看，寫清楚是哪一個動作，不叫買賣', E.sent.length === 1 && /修改可能沒有存進去/.test(E.sent[0]) && /已賣.*測試 9999/.test(E.sent[0]) && E.kv.editLost.L.length === 1, [E.sent, E.kv.editLost]);
    r = await call(E, '/swing/state', {}, at('14:54')); ok('網頁也看得到', r.j.editLost.length === 1 && r.j.editLost[0].do === 'sell', r.j.editLost); await run(E, '14:55', '15:05'); ok('不會一直重複提醒', E.sent.filter(x => /修改可能/.test(x)).length === 1, E.sent);
    await call(E, '/swing/sell', { body: { id: 'a', price: 101, date: D } }, at('15:06')); await run(E, '15:07', '15:13'); ok('重新按過之後：自動解除', !E.kv.editLost.L.length && E.kv.swing.closed.length === 1, [E.kv.editLost, E.kv.swing]);
    E = env(); cut(E, 'swing', () => raw(E, '/swing/buy', { code: '8888', name: '乙', date: D, price: 50, shares: 10 })); await call(E, '/swing/ingest', { body: good() }, at('14:47')); await run(E, '14:48', '14:53'); ok('「已買」被蓋掉：一樣找得到', E.kv.editLost.L[0].do === 'buy' && E.kv.editLost.L[0].code === '8888', E.kv.editLost);
    E = env(); cut(E, 'swing', () => raw(E, '/swing/edit', { id: 'a', price: 99 })); await call(E, '/swing/ingest', { body: good() }, at('14:47')); await run(E, '14:48', '14:53'); ok('改買價被蓋掉：一樣找得到', E.kv.editLost.L[0].do === 'edit', E.kv.editLost);
    E = env(); await call(E, '/swing/buy', { body: { code: '8888', name: '乙', date: D, price: 50, shares: 10 } }, at('10:00')); const id = E.kv.swing.positions[1].id; await call(E, '/swing/edit', { body: { id, price: 51 } }, at('10:05')); await call(E, '/swing/sell', { body: { id, price: 55, date: D } }, at('10:10')); await call(E, '/swing/delete', { body: { id } }, at('10:20')); await run(E, '10:21', '10:40'); ok('正例：買、改、賣、刪正常存好，不會誤報', !(E.kv.editLost || { L: [] }).L.length && !E.sent.length, [E.kv.editLost, E.sent]);
    E = env(); E.putFail = k => /^ed:/.test(k); r = await call(E, '/swing/sell', { body: { id: 'a', price: 101, date: D } }, at('14:47')); ok('修改紀錄寫不進去：不存，請你再按一次', r.status === 503 && E.kv.swing.positions.length === 1, r.j);
    E = env(); cut(E, 'zz', () => 0); const get = E.env.KV.get; let g = 0; E.env.KV.get = async (k, t) => (k === 'swing' && t !== 'json' && ++g === 2 ? JSON.stringify({ ...E.kv.swing, rev: 'other' }) : get(k, t)); r = await call(E, '/swing/sell', { body: { id: 'a', price: 101, date: D } }, at('14:47')); ok('存之前發現剛被改過：明確拒絕，修改紀錄一起拿掉，不會誤報', r.status !== 200 && !Object.keys(E.kv).some(k => /^ed:/.test(k)), [r.status, r.j, Object.keys(E.kv)]);
    // 兩個分頁同時按：KV 沒有鎖，先寫的那個會不見（這是現在的限制，只能事後找出來，見 57 號檔的方案比較）
    E = env({ swing: { positions: [P(), P({ id: 'b', code: '8888', name: '乙' })], closed: [], rev: 'r' } }); cut(E, 'swing', () => raw(E, '/swing/sell', { id: 'a', price: 101, date: D })); await call(E, '/swing/sell', { body: { id: 'b', price: 102, date: D } }, at('10:02')); const gone = E.kv.swing.positions.map(p => p.id).join(); E.sent = []; await run(E, '10:03', '10:10'); await go(E, at('10:10'), () => W.editCheck(E.env, at('10:10'))); ok('已知限制：兩個分頁同時賣不同檔，先寫的會不見；5 分鐘內找出來請你重按', gone === 'a' && E.kv.editLost.L.length === 1 && E.kv.editLost.L[0].code === '9999', [gone, E.kv.editLost]);
    // 補回來的時候，這段時間你改過持倉
    E = env(); cut(E, 'swing', () => raw(E, '/swing/ingest', good())); await call(E, '/swing/ingest', { body: part() }, at('14:47')); await call(E, '/swing/edit', { body: { id: 'a', shares: 500 } }, at('14:48')); await run(E, '14:50', '14:51'); ok('合格之後你改過持倉：不用舊的合格版本補回來，你的修改不動，結果維持缺資料、會再叫掃描', E.kv.swing.positions[0].shares === 500 && !E.kv.swing.scan.okAt && E.kv.swing.scan.miss.length > 0, E.kv.swing.positions);
    ok('保護副本和修改紀錄都有期限，會自己清掉', E.ttl['ok:' + D] === 259200 && Object.entries(E.ttl).filter(([k]) => /^ed:/.test(k)).every(([, v]) => v === 259200), E.ttl);
  });

  await sec('維護和退回安全版', async () => {
    const SF = await load([], require('path').join(__dirname, '..', 'worker-safe.js')), min = (X, hm) => go(E, at(hm), async () => { const L = []; await X.default.scheduled({ scheduledTime: at(hm) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; });
    E = env(); await ing(E, '14:46', { partial: ['x'] }); E.tg = 'fail'; await ing(E, '14:50'); E.tg = 'ok'; const keep = JSON.stringify([E.kv.swing, E.kv['ok:' + D], E.kv.runs]); E.sent = []; for (const hm of ['14:52', '14:55', '15:10', '15:14']) await min(SF, hm); ok('換成安全版：第三批的新資料原封不動，不觸發掃描、不送收盤報告', JSON.stringify([E.kv.swing, E.kv['ok:' + D], E.kv.runs]) === keep && !E.ask.length && !E.sent.some(x => /收盤整理|收盤結果|更正/.test(x)), [E.ask, E.sent]);
    for (const hm of ['15:20', '15:22', '15:27']) await min(W, hm); ok('換回來：停用前算好的更正作廢，不補送', !E.sent.some(x => /🔄 更正|要賣・全部賣/.test(x)) && E.kv.fixPush.status === 'void', [E.sent, E.kv.fixPush]);
    E = env({}, { env: { MAINT: '維護中' } }); for (const hm of ['14:40', '15:10']) await min(W, hm); r = await call(E, '/swing/closed', { body: { date: D } }, at('15:12')); ok('維護中：不叫掃描、不警告，網頁也不能標休市', !E.ask.length && !E.sent.some(x => /收盤結果/.test(x)) && r.status === 423 && !E.kv.runsOff, [E.sent, r.status]);
  });

  await sec('54-B3-5 沒有權杖要講清楚', async () => {
    E = env({}, { env: { GH_TOKEN: '' } }); r = await call(E, '/swing/state', {}, at('10:00')); ok('網頁知道不能主動觸發', r.j.canAsk === false); await go(E, at('14:40'), async () => { const L = []; await W.default.scheduled({ scheduledTime: at('14:40') }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }); ok('工作紀錄寫成沒成功', E.kv.jobs.bad.kick > 0, E.kv.jobs);
    E = env(); r = await call(E, '/swing/state', {}, at('10:00')); ok('有設定：只回有沒有，不回權杖', r.j.canAsk === true && !/"g"/.test(r.t));
    E = env(); await ing(E, '14:46', { partial: ['x'] }); await run(E, '14:46', '16:30'); ok('一直缺資料：14:46、15:00、15:25、16:20 各試一次，之後不再試', E.ask.length === 4 && ['again', 'more', 'last'].every(k => rec(E).ask[k][1]), [E.ask.length, rec(E)]);
  });

  await sec('一項出錯不拖累其他項', async () => {
    E = env({ swing: { positions: [], closed: [] } }); const get = E.env.KV.get; E.env.KV.get = async (k, t) => { if (k === 'runs') throw new Error('KV GET failed'); return get(k, t); };
    await go(E, at('15:20'), async () => { const L = []; await W.default.scheduled({ scheduledTime: at('15:20') }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }); ok('觸發紀錄讀不到：15:20 的補跑照做，工作紀錄記成出錯', E.ask.length === 1 && E.kv.jobs.bad.kick && !E.kv.jobs.ok.kick, [E.ask, E.kv.jobs]);
  });
  await sec('網頁拿得到、沒有個人資料', async () => {
    E = env(); await ing(E, '14:47'); await run(E, '14:47', '14:48'); r = await call(E, '/swing/state', {}, at('15:30')); ok('狀態裡有紀錄', r.j.runs.length === 1 && r.j.runs[0].ok === at('14:47') && !/9999|測試/.test(JSON.stringify(r.j.runs)), r.j.runs);
    ok('不開新倉期間：結果合格也不會帶出買進欄位', r.j.scan.buyOk === false && r.j.scan.okAt > 0, r.j.scan);
    E = env(); let w = 0; const put = E.env.KV.put; E.env.KV.put = async (k, ...a) => { if (k === 'runs') w++; return put(k, ...a); }; await run(E, '14:40', '16:00'); ok('一天寫入次數很少', w <= 8, w);
  });
  log(bad ? `${n} 項，${bad} 項不符` : `${n} 項，全部通過`);
  process.exit(bad ? 1 : 0);
})();
