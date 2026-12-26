/*
 * 第三批測試（A2）：node swing/test-batch3.js（假資料，不連網路）
 *   Worker 14:40 主動請 GitHub 掃描、合格的條件跟實際存進去的一樣、兩個成績照平台接受的時間算、不能確認的日子不當成休市、同時寫入不會無聲遺失
 */
'use strict';
const fs = require('fs'), path = require('path');
const { D, PREV, NEXT, at, load, mk, go, caller, P } = require('./fake.js');
const S = require('../states.js'), log = console.log, DAY = 86400e3, read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

(async () => {
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 900)); };
  const sec = async (name, f) => { log('── ' + name); try { await f(); } catch (e) { ok(name + '：測試中斷', false, e.stack); } };
  const W = await load(['closeRun', 'swingKick', 'scanMiss', 'reportRetry', 'pushing', 'healScan', 'editCheck', 'runsView', 'ordersWatch', 'runCheck', 'swingIntraday']), call = caller(W);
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
  const body = (o = {}, date = D) => ({ v: 1, date, made: `${date}T06:46:00.000Z`, buyOk: true, cands: [], nearMiss: [], hold: [], universe: { fresh: 850, want: 860, mk: mkt(date) }, market: { date, close: 30000, upper: 31000, lower: 29000, trend: 1 }, posRead: true, posN: 1, positions: [up({ lastDate: date, day: date, pv: PV })], ...o });
  const ing = (E, hm, o, d = D) => call(E, '/swing/ingest', { body: body({ made: new Date(at(hm, d) - 5000).toISOString(), ...o }, d) }, at(hm, d));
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
    const miss = async (o, hm = '14:47') => { E = env(); await ing(E, hm, o); return (E.kv.swing.scan.miss || []).join(); };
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
    await no('沒帶持倉版本', { positions: [up()] }, /1 檔持倉沒有算出來/); await no('持倉版本不一樣（途中改過）', { positions: [up({ pv: 'x' })] }, /1 檔/);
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
    const one = async (u, p = {}, kv = {}) => { E = env({ swing: { positions: [P(p)], closed: [], rev: 'r' }, ...kv }); const was = JSON.parse(JSON.stringify(E.kv.swing.positions[0])), pv = [was.date, was.price, was.shares, was.A, '', was.rs || ''].join('|'); r = await ing(E, '14:47', { raw: true, positions: [].concat(u).map(x => ({ ...x, pv })) }); return { was, p: E.kv.swing.positions[0], c: E.kv.swing.scan, t: E.sent.join() }; };
    // 除了 chk、err，其他欄位要跟原本一模一樣；沒有合格、沒有保護副本、沒有叫賣
    const kept = x => { const { chk, err, ...a } = x.p, { chk: c0, err: e0, ...b } = x.was; return JSON.stringify(a) === JSON.stringify(b) && !!chk && !x.c.okAt && !E.kv['ok:' + D] && /1 檔持倉沒有算出來/.test(x.c.miss.join()) && !/要賣・全部賣|持有滿 60 天/.test(x.t); };
    let x = await one(up({ skip: -1, days: 11, expire: true })); ok('56 的反例：skip −1、第 11 天卻寫滿 60 天 → 原本的持倉不動、標待核、不叫賣', kept(x) && x.p.skip === undefined && !x.p.expire && x.p.days === 10, x);
    const B = [['滿 60 天、卻沒寫到期', { days: 60 }], ['59 天、沒寫下次到期', { days: 59 }], ['第 11 天寫下次到期', { expireTomorrow: true }], ['沒跌破寫跌破', { broke: true, brokeOn: D }], ['跌破寫沒跌破', { last: 85, broke: false, brokeOn: undefined }], ['跌破日在買進之前', { last: 85, brokeOn: '2026-09-01' }], ['跌破日在未來', { last: 85, brokeOn: NEXT }], ['跌破沒寫日期', { last: 85, brokeOn: undefined }], ['沒跌破卻有跌破日', { brokeOn: D }],
      ['天數比日曆還多', { days: 500, expire: true }], ['天數加不算的比日曆還多', { days: 50, skip: 60 }], ['停損線低於最初停損', { stop: 80 }], ['收盤價高於最高收盤', { last: 120 }], ['換算比例離譜', { adj: 1000 }], ['沒寫零成交', { zero: undefined }], ['零成交是文字', { zero: 'no' }], ['代號是別檔', { code: '8888' }], ['欄位日期是昨天', { day: PREV }], ['停牌日在買進之前', { halts: ['2026-01-05'] }], ['停牌日是週末', { halts: ['2026-12-19'] }], ['停牌日重複', { halts: [PREV, PREV] }], ['股數比例是 0', { sf: 0 }], ['ATR 不是數字', { A: 'x' }]], fail = [];
    for (const [k, o] of B) { x = await one(up(o)); if (!kept(x)) fail.push([k, x.p, x.c.miss]); } ok(`${B.length} 種自相矛盾或少欄位的資料：全部不寫、待核、不叫賣`, !fail.length, fail);
    x = await one(up({ days: 60, expire: false }), { broke: true, brokeOn: PREV, chk: 'jump', err: '股價突然少了三成' }); ok('原本就有的警告：不會被換掉或清掉', x.p.chk === 'jump' && x.p.err === '股價突然少了三成' && x.p.broke === true, x);
    x = await one([up(), up({ stop: 95 })]); ok('同一筆送兩次、內容不同：兩份都不採用', kept(x), x);
    for (const [k, o, p] of [['一般', {}], ['跌破', { last: 85 }], ['滿 60 天', { days: 60, expire: true }], ['第 59 天', { days: 59, expireTomorrow: true }], ['零成交、以前跌破還沒處理', { zero: true, last: 100, broke: true, brokeOn: PREV }], ['當天買進', { days: 1 }, { date: D, lastDate: D, days: 1 }], ['除權息後比例 0.95', { adj: 0.95, stop: 90, initStop: 85.5 }]]) { x = await one(up(o), p); ok(`正例：${k}，照常寫入、算合格`, x.c.okAt > 0 && !x.p.chk && x.p.days === up(o).days, x); }
    // 停牌、減資分割的證據
    const ev = (o, p, kv) => one({ id: 'a', code: '9999', day: D, chk: 'split', err: '減資停牌中', ev: '2026-12-17', evl: '2026-12-16', evs: 0.8, ...o }, p, kv), hl = (o, p, kv) => one({ id: 'a', code: '9999', day: D, chk: 'halt', err: '停牌', halts: [PREV, D], ...o }, p, kv);
    x = await ev({ ev: '2000-01-01', err: 'test', evl: undefined, evs: undefined }); ok('56 的反例：事件日期寫 2000 年：不算合格', !x.c.okAt && /1 檔/.test(x.c.miss.join()) && !!x.p.chk, x);
    const E1 = [['事件在買進之前', { ev: '2026-09-30', evl: '2026-09-29' }], ['事件比最後成交早', { evl: '2026-12-18' }], ['事件在未來', { ev: NEXT }], ['停太久（超過 31 天）', { ev: '2026-11-10', evl: '2026-11-09' }], ['沒有換算比例', { evs: undefined }], ['比例是 1', { evs: 1 }], ['沒有最後成交日', { evl: '' }], ['別檔的事件', { code: '8888' }], ['昨天的資料', { day: PREV }]], f1 = []; for (const [k, o] of E1) { x = await ev(o); if (x.c.okAt || !x.p.chk) f1.push(k); } ok('減資分割的證據有任何一項不對：都不算合格', !f1.length, f1);
    x = await ev({}); ok('正例：買進之後、最近停牌的減資：算合格，這檔標先核對', x.c.okAt > 0 && x.p.chk === 'split', x);
    x = await hl({}, {}, { halts: { day: D, tse: ['9999'] } }); ok('正例：官方停牌、Worker 自己的名單也有', x.c.okAt > 0 && x.p.chk === 'halt' && x.p.halts.join() === [PREV, D].join(), x);
    const H1 = [['Worker 自己的名單說沒有停牌', {}, {}, { halts: { day: D, tse: ['1111'] } }], ['上櫃沒有官方來源', {}, { mkt: 'otc' }], ['停牌日在買進之前', { halts: ['2026-09-01', D] }], ['沒有今天', { halts: [PREV] }], ['停牌日是週末', { halts: ['2026-12-19', D] }], ['未來', { halts: [D, NEXT] }]], f2 = []; for (const [k, ...a] of H1) { x = await hl(...a); if (x.c.okAt || !x.p.chk || (k !== '沒有今天' && k[0] !== 'W' && k[0] !== '上' && x.p.halts)) f2.push([k, x.p]); } ok('停牌的證據不對：都不算合格，亂寫的日期不會存', !f2.length, f2);
  });

  await sec('56-B3-1、B3-2 補回之前重新審、現在還合不合格', async () => {
    const put = (E, f) => { f(E.kv.swing); };
    // 合格副本是 A（777 股），現在主要的那份是 A（888 股）加上新的 B，而且缺資料
    const seed = async () => { E = env(); await ing(E, '14:47'); E.sent = []; put(E, s => { s.positions[0].shares = 888; s.positions.push(P({ id: 'b', code: '8888', name: '乙' })); s.scan = { ...s.scan, miss: ['名單不完整'], rid: 'bad' }; delete s.scan.okAt; delete s.scan.pvs; }); };
    await seed(); const b0 = JSON.stringify(E.kv.swing); let h; await go(E, at('14:52'), async () => { h = await W.healScan(E.env, at('14:52')); }); ok('56 的反例：持倉已經換成 A 888 股加 B：不補、不掛舊的合格時間、原本的內容不動', h === false && JSON.stringify(E.kv.swing) === b0, [h, E.kv.swing]);
    await run(E, '15:00', '15:01'); ok('而且會再叫一次掃描', E.ask.length === 1, E.ask);
    await seed(); put(E, s => { s.scan = null; }); await go(E, at('14:52'), async () => { h = await W.healScan(E.env, at('14:52')); }); ok('主要那份完全沒有今天的結果：可以先存，但寫缺資料、新的版本號、沒有合格時間', h === false && !E.kv.swing.scan.okAt && E.kv.swing.scan.miss.length > 0 && E.kv.swing.scan.rid !== E.kv['ok:' + D].rid && E.kv.swing.positions.every(p => p.chk), E.kv.swing);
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
    const good = () => body({ made: new Date(at('14:47') - 5000).toISOString() }), part = () => body({ made: new Date(at('14:47') - 4000).toISOString(), partial: ['上櫃'], positions: [{ id: 'a', code: '9999', chk: 'data', err: 'x', day: D, pv: PV }] });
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
