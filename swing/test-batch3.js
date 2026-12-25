/*
 * 第三批測試（A2）：node swing/test-batch3.js（假資料，不連網路）
 *   Worker 14:40 主動請 GitHub 掃描、15:15 前一定有明確結果、同時送來只留一份、兩個成績分開算
 */
'use strict';
const fs = require('fs'), path = require('path');
const { D, PREV, NEXT, at, load, mk, go, caller, P } = require('./fake.js');
const S = require('../states.js'), log = console.log, DAY = 86400e3, read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

(async () => {
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 900)); };
  const sec = async (name, f) => { log('── ' + name); try { await f(); } catch (e) { ok(name + '：測試中斷', false, e.stack); } };
  const W = await load(['closeRun', 'swingKick', 'scanMiss', 'reportRetry', 'pushing']), call = caller(W);
  // 假 GitHub：gh = 依序的回覆（狀態碼或 'x' 連不上）；open = Yahoo 有沒有今天的資料；t00 = 證交所加權指數停在哪一天
  const env = (kv = {}, o = {}) => {
    const X = mk({ swing: { positions: [P()], closed: [], rev: 'r' }, ...kv }, { GH_TOKEN: 'g', ...o.env }); X.ask = []; const gh = [...(o.gh || [])], open = o.open === undefined ? true : o.open;
    X.up = async (u, q) => {
      if (/dispatches/.test(u)) { X.ask.push(JSON.parse(q.body)); const s = gh.length ? gh.shift() : 204; if (s === 'x') throw new Error('連不上'); return new Response(null, { status: s }); }
      if (/TWII/.test(u)) { if (open === null) return new Response('', { status: 500 }); return new Response(JSON.stringify({ chart: { result: [{ timestamp: [at('09:00', open ? X.day || D : PREV) / 1000] }] } })); }
      throw new Error('不連網路');
    };
    X.rows = o.t00 === undefined ? [{ c: 't00', z: '1' }] : o.t00 === null ? [] : [{ c: 't00', z: '1', tlong: String(at('13:30', o.t00)) }];
    return X;
  };
  const tick = (E, hm, d = D) => go(E, at(hm, d), async () => { await W.closeRun(E.env, at(hm, d)); await W.swingKick(E.env, at(hm, d)); });
  const run = async (E, a, b, d = D) => { for (let t = at(a, d); t <= at(b, d); t += 60000) await go(E, t, async () => { for (const f of [W.closeRun, W.swingKick, W.reportRetry]) await f(E.env, t).catch(() => {}); }); };      // 跟正式排程一樣，一項出錯不影響其他項
  const up = (o = {}) => ({ id: 'a', code: '9999', A: 4, adj: 1, sf: 1, hiClose: 105, stop: 90, initStop: 90, last: 100, lastDate: D, days: 11, skip: 0, unk: 0, expire: false, expireTomorrow: false, pnlPct: 0, ...o });
  const body = (o = {}, date = D) => ({ v: 1, date, made: `${date}T06:46:00.000Z`, buyOk: true, cands: [], nearMiss: [], hold: [], universe: { fresh: 850, want: 860 }, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, posRead: true, positions: [up({ lastDate: date })], ...o });
  const ing = (E, hm, o, d = D) => call(E, '/swing/ingest', { body: body({ made: new Date(at(hm, d) - 5000).toISOString(), ...o }, d) }, at(hm, d));
  const rec = (E, d = D) => ((E.kv.runs || {}).L || []).find(x => x.d === d) || {};

  await sec('主要觸發', async () => {
    E = env(); await run(E, '14:30', '14:39'); ok('14:40 之前不叫', !E.ask.length);
    await run(E, '14:40', '14:46'); ok('14:40 叫一次就好，寫明是 Worker 觸發，只跑 main', E.ask.length === 1 && E.ask[0].ref === 'main' && E.ask[0].inputs.by === 'worker' && !E.sent.length, E.ask);
    await ing(E, '14:47'); await run(E, '14:47', '15:25'); ok('準時合格：不再叫、不發延遲警告，總共一則收盤整理', E.ask.length === 1 && E.sent.length === 1 && /結果：✅ 合格完成（14:47）/.test(E.sent[0]), [E.ask.length, E.sent]);
    ok('兩個時間都記下來', rec(E).ok === at('14:47') && rec(E).told === at('14:47') && !rec(E).warn, rec(E));
    E = env({}, { gh: ['x', 500, 204] }); await run(E, '14:40', '14:49'); ok('GitHub 連不上、回 500：同一個時段最多試 3 次，叫成功就停', E.ask.length === 3 && rec(E).ask.main[1] === at('14:42'), rec(E));
    E = env({}, { gh: Array(20).fill(401) }); await run(E, '14:40', '15:25'); ok('權杖失效（401）：兩個時段各 3 次就停，警告寫出原因、不帶權杖', E.ask.length === 7 && E.sent.length === 1 && /沒有成功（GitHub 回覆 HTTP 401）/.test(E.sent[0]), [E.ask.length, E.sent]);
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
    E = env(); E.tg = 'fail'; await ing(E, '14:47'); await run(E, '14:47', '14:49'); ok('合格但推播失敗：合格有記、送達沒記，不混在一起', rec(E).ok === at('14:47') && !rec(E).told, rec(E)); E.tg = 'ok'; await run(E, '14:50', '15:14'); ok('補送成功：記送到的時間，沒有多發延遲警告', rec(E).told > at('14:47') && E.sent.length === 1 && !/延遲】/.test(E.sent[0]), [E.sent, rec(E)]);
    E = env(); E.kv.swing = 'x{'; await run(E, '14:40', '15:20'); ok('持倉資料讀不到：不叫掃描，警告講是資料的問題，也不動原本的資料', E.ask.filter(Boolean).length <= 1 && E.sent.length === 1 && E.kv.swing === 'x{', [E.ask.length, E.sent]);
  });

  await sec('休市和不能確認', async () => {
    E = env({}, { open: false, t00: PREV }); await run(E, '14:40', '15:14'); ok('國定假日：兩個來源都正常回覆、都停在昨天，不吵你，也不算進成績', !E.sent.length && rec(E).off === 1 && S.runScore(E.kv.runs.L, at('16:00')).n === 0, [E.sent, rec(E)]);
    E = env({}, { open: false, t00: null }); await run(E, '15:10', '15:14'); ok('有一個來源查不到：不能當成休市，照樣警告並寫不能確認', E.sent.length === 1 && /不能確定今天有沒有開盤/.test(E.sent[0]) && !rec(E).off, [E.sent, rec(E)]);
    E = env({}, { open: null, t00: PREV }); await run(E, '15:10', '15:14'); ok('另一個來源查不到：一樣', E.sent.length === 1 && !rec(E).off, [E.sent, rec(E)]);
    E = env({}, { open: false, t00: D }); await run(E, '15:10', '15:14'); ok('Yahoo 停在昨天、證交所有今天：是開盤日，照警告', E.sent.length === 1 && !/休市/.test(E.sent[0]), E.sent);
    E = env({}, { open: false, t00: PREV }); await run(E, '15:10', '15:14'); await ing(E, '15:40'); await run(E, '15:40', '15:45'); ok('誤判休市後結果來了：改回開盤日，算沒有準時', !rec(E).off && S.runScore(E.kv.runs.L, at('16:00')).n === 1 && S.runScore(E.kv.runs.L, at('16:00')).ok === 0, rec(E));
  });

  await sec('缺資料、只留一份有效結果', async () => {
    const miss = async (o, hm = '14:47') => { E = env(); await ing(E, hm, o); return (E.kv.swing.scan.miss || []).join(); };
    ok('合格：沒有缺', await miss({}) === '' && E.kv.swing.scan.okAt === at('14:47'));
    ok('缺市場', await miss({ partial: ['上櫃'] }) === '名單不完整' && !E.kv.swing.scan.okAt); ok('讀不到持倉', /讀不到持倉/.test(await miss({ posRead: false })));
    ok('有持倉沒算出來', /1 檔持倉沒有算出來/.test(await miss({ positions: [] })) && /1 檔/.test(await miss({ positions: [{ id: 'a', code: '9999', chk: 'data', err: 'x' }] })));
    ok('停牌不算缺資料', await miss({ positions: [{ id: 'a', code: '9999', chk: 'halt', err: 'x' }] }) === ''); ok('沒有完整度紀錄：不能當成合格', /沒有完整度紀錄/.test(await miss({ universe: {} })));
    ok('13:40 就手動跑：收盤價可能還沒定，不算合格', /收盤價可能還沒定/.test(await miss({}, '13:40'))); await run(E, '14:40', '14:41'); ok('而且 14:40 照樣再掃一次', E.ask.length === 1);
    E = env(); await run(E, '14:40', '14:45'); await ing(E, '14:46', { partial: ['上櫃'] }); await run(E, '14:46', '15:01'); ok('14:46 缺資料：15:00 再掃一次', E.ask.length === 2 && rec(E).miss === 1, [E.ask, rec(E)]);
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
    E = env(); E.kv.swing.positions = [];
    for (const [i, d] of wk.entries()) { E.day = d; E.kv.beat = { at: at('14:39', d) };
      const hol = i === 3; if (hol) E.rows = [{ c: 't00', z: '1', tlong: String(at('13:30', '2026-12-01')) }]; else E.rows = [{ c: 't00', z: '1' }]; const up0 = E.up; if (hol) E.up = async (u, q) => (/TWII/.test(u) ? new Response(JSON.stringify({ chart: { result: [{ timestamp: [at('09:00', '2026-12-01') / 1000] }] } })) : up0(u, q));
      await run(E, '14:40', '14:46', d); if (!hol && i !== 5 && i !== 7) await ing(E, '14:47', { positions: [] }, d); await run(E, '14:47', '15:19', d); if (i === 5) await ing(E, '16:10', { positions: [] }, d); await run(E, '16:10', '16:15', d); E.up = up0; }
    const q = S.runScore(E.kv.runs.L, at('16:20', wk[10])); ok('11 個平日、1 天休市、1 天很晚、1 天沒來：明確結果 10／10，準時合格 8／10', q.n === 10 && q.told === 10 && q.ok === 8 && q.gap === 0, [q, E.kv.runs.L]);
    const cut = S.runScore(E.kv.runs.L.filter((x, i) => i !== 6), at('16:20', wk[10])); ok('中間有一天 Worker 停掉、沒有紀錄：另外寫出來，不會當成成功', cut.gap === 1 && cut.n === 9, cut);
    ok('今天 15:15 之前還不算進成績', S.runScore(E.kv.runs.L, at('15:00', wk[10])).n === 9); ok('只留 30 天', E.kv.runs.L.length <= 30);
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
