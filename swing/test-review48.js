/*
 * ChatGPT 48 號檔的反例：node swing/test-review48.js
 *   48-1：以前留下的備份檔還在，不等於那天備份成功。壞列、檢查碼錯、缺掛單表的只能看，不能算成功、不能蓋掉失敗訊息、不能擋住當天重存
 * 全部用假資料、假時間，不連網路。WORKER_FILE、SAFE_FILE=舊版路徑 可以拿舊版來對照。
 */
'use strict';
const fs = require('fs'), path = require('path'), T = require('./fake.js'), { D, PREV, NEXT, at, mk, go, P } = T;
(async () => {
  const WF = process.env.WORKER_FILE || path.join(__dirname, '..', 'worker.js'), SF = process.env.SAFE_FILE || path.join(__dirname, '..', 'worker-safe.js');
  const W = await T.load([], WF), call = T.caller(W), safe = T.caller(await T.load([], SF)), clone = x => JSON.parse(JSON.stringify(x));
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 1500)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  const row = o => ({ code: '9999', name: '測試', b1: 94, b2: null, keep: null, stop: 90, stopBy: '1h', ...o }), orders = { date: D, set: `${D}T00:55:00.000Z`, rows: [row()] };
  const data = { positions: [P()], closed: [], orders }, SW = { positions: [P()], closed: [], rev: 'r1' }, K = 'bk:' + D, KP = 'bk:' + PREV, FAIL = { day: D, at: at('18:00'), why: { orders: 'none' } };
  const start = (more = {}, env) => { E = mk({ swing: SW, orders, beat: { at: at('13:58') }, ...clone(more) }, env); };
  const tick = async (hm, d) => { try { await go(E, at(hm, d), async () => { const L = []; await W.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }); } catch (e) { /* 這一分鐘中斷 */ } };
  const list = async (c = call, hm = '18:03', d = D) => (await c(E, '/backup/list', {}, at(hm, d))).j, exp = (c, k) => c(E, '/backup/export?key=' + k), names = L => (L || []).map(x => x.key).join(), fresh = (d = D) => T.bks(E, d).filter(k => k !== 'bk:' + d);
  const hide = (key, m) => { const g = E.env.KV.get; E.env.KV.get = async (k, t) => { if (k !== key) return g(k, t); if (m === '錯') throw new Error('KV GET failed'); return null; }; return () => { E.env.KV.get = g; }; };
  // 不能算成功的舊檔：[內容, 狀態, 比對的結果]
  const BAD = { 內層壞列: [await T.file({ ...data, positions: [P(), { id: 'b' }] }), 'bad', 400], 掛單價位是文字: [await T.file({ ...data, orders: { ...orders, rows: [row({ b1: '九十四' })] } }), 'bad', 400], 檢查碼錯: [{ ...await T.file(data), sum: '0'.repeat(64) }, 'bad', 400], 沒有檢查碼: [(({ sum, ...x }) => x)(await T.file(data)), 'bad', 400],
    存好之後股數被改過: [{ ...await T.file(data), data: { ...data, positions: [P({ shares: 1 })] } }, 'bad', 400], 缺掛單表: [await T.file({ ...data, orders: null }), 'part', 'partial'], 沒有掛單表這一欄: [await T.file({ positions: [P()], closed: [] }), 'part', 'partial'], 缺掛單表又檢查碼錯: [{ ...await T.file({ ...data, orders: null }), sum: 'x' }, 'bad', 400],
    不是備份檔: [{ old: 1 }, 'bad', 400], 是清單: [[], 'bad', 400], 舊名稱的零筆: [await T.file({ positions: [], closed: [], orders: { ...orders, rows: [] } }), 'unsure', 'diff'] };

  await sec('48-1 不完整的舊檔：能看，但不算成功', async () => {
    const mark = [], l = [], save = [], cmp = [], sf = [];
    for (const [name, [old, state, want]] of Object.entries(BAD)) {
      start({ [K]: old, bkFail: FAIL }); const was = JSON.stringify(E.kv[K]), a = await exp(call, K), b = await exp(safe, K), L1 = await list(call, '18:00'), S1 = await list(safe, '18:00');
      if (a.status !== 200 || a.t !== b.t || !a.j.check || a.j.check.state !== state || !a.j.unverified || JSON.stringify(a.j.data) !== JSON.stringify(old.data)) mark.push([name, a.t.slice(0, 300), b.t.slice(0, 200)]);
      if (L1.list.length || names(L1.other) !== K || L1.other[0].state !== state || !L1.other[0].why || !L1.fail || L1.fail.day !== D) l.push([name, L1]); if (JSON.stringify(L1) !== JSON.stringify(S1)) sf.push([name, L1, S1]);
      const c = await call(E, '/backup/restore', { body: { backup: clone(old) } }), c2 = await call(E, '/backup/restore', { body: { backup: a.j } }); if (typeof want === 'number' ? c.status !== want || c2.status !== want : c.j.status !== want || c2.j.status !== want) cmp.push([name, c.t.slice(0, 200), c2.t.slice(0, 200)]);
      await tick('18:01'); await tick('18:02'); await tick('18:09'); const F = fresh(), L2 = await list(), S2 = await list(safe);
      if (F.length !== 1 || E.n[F[0]] !== 1 || E.kv[F[0]].data.positions[0].shares !== 777 || E.kv[F[0]].data.orders.rows.length !== 1 || E.n[K] || JSON.stringify(E.kv[K]) !== was || names(L2.list) !== F[0] || L2.fail || names(L2.other) !== K || JSON.stringify(L2) !== JSON.stringify(S2) || E.sent.length) save.push([name, F, E.n, L2]);
    }
    ok(`共 ${Object.keys(BAD).length} 種：兩版都照原樣給得回來，附註的狀態一字不差`, !mark.length, mark); ok('清單不算成功，另外列出原因；失敗訊息還看得到', !l.length, l); ok('安全版的清單跟正常版一樣', !sf.length, sf);
    ok('比對：不合格的不收，缺掛單表的只做部分比對；帶著附註的檔也一樣', !cmp.length, cmp); ok('當天另外存成一份完整的、只寫一次；舊檔一字不差、沒有被寫過；之後失敗訊息才消失', !save.length, save);
    start({ [K]: BAD.內層壞列[0], [KP]: BAD.缺掛單表[0] }); r = await list(); ok('只有不完整的舊檔、也沒有失敗紀錄：不說有成功的備份', !r.list.length && r.other.length === 2 && !r.fail, r);
    start({ [K]: '{壞掉' }); r = await exp(call, K); const b = await exp(safe, K); await tick('18:00'); ok('舊檔整份壞掉：說讀不出來，兩版一樣；當天照樣另存', r.status === 500 && r.t === b.t && fresh().length === 1 && E.kv[K] === '{壞掉' && (await list()).other[0].state === 'bad', [r.t, b.t]);
  });

  await sec('48-1 正例：完整合格的舊檔照樣認得', async () => {
    const G = { 正常: data, 沒有交易紀錄也沒有掛單: { ...data, orders: { ...orders, rows: [] } }, 只有已賣紀錄: { positions: [], closed: [P({ id: 'c1', sellDate: '2026-12-01', sellPrice: 1 })], orders }, 補登還沒有停損線: { ...data, positions: [P({ A: null, stop: null, initStop: null })] } }, w = [];
    for (const [name, x] of Object.entries(G)) { start({ [K]: await T.file(x), bkFail: FAIL }); const a = await exp(call, K), b = await exp(safe, K); for (const m of ['18:01', '18:02', '18:09']) await tick(m); r = await list(); if (a.j.check.state !== 'full' || a.j.unverified || a.t !== b.t || fresh().length || names(r.list) !== K || r.fail || r.other.length || E.n[K]) w.push([name, a.t.slice(0, 200), r]); }
    ok(`${Object.keys(G).length} 種：標已核實完整、算成功、不再多存、舊檔不動`, !w.length, w);
    start({ [K + '-1755-abcd1234']: await T.file(data) }); await tick('18:00'); ok('第十二稿存的（沒有新記號、名稱較短）：打開檢查過就認得，不再多存', T.bks(E).length === 1 && (await list()).list.length === 1, T.bks(E));
    const Z = { positions: [], closed: [], orders: { ...orders, rows: [] } }; start({ swing: { positions: [], closed: [] }, orders: Z.orders }); await tick('18:00'); await tick('18:01'); const k = T.bks(E); r = await exp(call, k[0]); ok('真的 0 筆的新備份：算成功，只存一份', k.length === 1 && r.j.check.state === 'full' && names((await list()).list) === k[0], [k, r.t]);
    start(); await tick('18:00'); const k1 = T.bks(E)[0]; let reads = 0; const g = E.env.KV.get; E.env.KV.get = async (a, t) => { if (a.startsWith('bk:')) reads++; return g(a, t); }; await tick('18:01'); await list(); ok('新存的備份有記號：之後每分鐘和看清單都不用打開它', reads === 0 && E.meta[k1].full === 1 && E.ttl[k1] === 40 * 86400 && /^bk:\d{4}-\d\d-\d\d-1800-[0-9a-f-]{36}$/.test(k1), [reads, k1]);
    r = await call(E, '/backup/restore', { body: { backup: (await exp(call, k1)).j } }); ok('新存的備份拿回來比對：一致', r.j.status === 'same', r.t);
  });

  await sec('48-1 幾天、幾份混在一起', async () => {
    start({ [KP]: await T.file(data) }); let off = hide('orders'); await tick('18:00'); off(); r = await list(call, '18:00'); ok('以前成功、今天失敗：失敗看得到，最近成功的是昨天', r.fail && r.fail.day === D && names(r.list) === KP, r);
    await tick('18:01'); r = await list(); ok('當天後來成功：失敗訊息消失，兩天都算成功', !r.fail && r.list.length === 2, r);
    start({ [K]: BAD.檢查碼錯[0] }); off = hide('swing', '錯'); for (let m = 0; m < 12; m++) await tick('18:' + String(m).padStart(2, '0')); off(); r = await list(call, '18:15'); ok('今天只有壞的舊檔、整段時間又讀不到：不存、不說成功、寫失敗', !fresh().length && !r.list.length && r.fail && r.fail.names === '持倉和交易紀錄' && r.other.length === 1, r);
    start({ [K]: BAD.缺掛單表[0], [K + '-1700-aaaa']: await T.file(data) }); await tick('18:00'); ok('今天有一份不完整、一份完整：算今天成功，不再多存', T.bks(E).length === 2 && names((await list()).list) === K + '-1700-aaaa', T.bks(E));
    for (const m of ['空', '錯']) { start({ [K]: await T.file(data), bkFail: FAIL }); off = hide(K, m); r = await list(); await tick('18:01'); off(); const l2 = await list(); ok(`今天的舊檔這次讀${m}：先說未核實、失敗訊息留著；另存一份，舊檔不動；恢復後兩份都算`, r.other[0].state === 'unsure' && r.fail && fresh().length === 1 && !E.n[K] && l2.list.length === 2 && !l2.fail, [r, l2]); }
    start({ [K]: BAD.內層壞列[0] }); const ls = E.env.KV.list; E.env.KV.list = async () => ({ keys: [] }); await tick('18:00'); await tick('18:01'); E.env.KV.list = ls; ok('清單暫時看不到：最多多存幾份，每份只寫一次，舊檔不動', fresh().length === 2 && fresh().every(k => E.n[k] === 1) && !E.n[K], E.n);
    start({ [K]: BAD.內層壞列[0] }); let i = 0; E.putFail = k => k.startsWith('bk:') && ++i <= 2; await tick('18:00'); const none = !fresh().length; await tick('18:01'); ok('寫入失敗一次：下一分鐘補存', none && fresh().length === 1, E.n);
    start({ [K]: BAD.內層壞列[0] }, { MAINT: '維護中' }); await tick('18:00'); r = await list(); ok('維護模式中：不另存，也不把舊檔說成成功', !fresh().length && !r.list.length && r.other.length === 1, r);
    start({ [K]: BAD.內層壞列[0] }); await tick('18:00'); await tick('18:00', NEXT); ok('隔天照常只存一份', fresh().length === 1 && T.bks(E, NEXT).length === 1, Object.keys(E.kv));
    const many = {}; for (let d = 1; d <= 20; d++) many['bk:2026-12-' + String(d).padStart(2, '0')] = BAD.缺掛單表[0]; start(many); let reads = 0; const g = E.env.KV.get; E.env.KV.get = async (a, t) => { if (a.startsWith('bk:')) reads++; return g(a, t); }; await tick('18:00'); await tick('18:01'); ok('每分鐘的排程只檢查當天的，不會打開其他天的舊檔', reads === 0 && T.bks(E).length === 1, reads);
    start({ [K]: BAD.檢查碼錯[0] }); const was = JSON.stringify(E.kv); await exp(call, K); await exp(safe, K); await list(); await list(safe); const kv = JSON.parse(JSON.stringify(E.kv)); delete kv.beat; const w0 = JSON.parse(was); delete w0.beat; delete kv.safeMode; ok('只是看清單、下載：不寫任何東西', JSON.stringify(kv) === JSON.stringify(w0) && !Object.keys(E.n).some(k => k.startsWith('bk')), E.n);
    E = mk({ swing: SW, orders, [K]: BAD.內層壞列[0] }); const q = []; for (const c of [call, safe]) for (const p of ['/backup/list', '/backup/export?key=' + K]) q.push((await c(E, p, { headers: { 'X-Key': 'no' } })).status); ok('沒有密碼：清單和舊檔都不給', q.every(s => s === 401 || s === 403), q);
  });

  const body = (f, name) => { const s = fs.readFileSync(f, 'utf8'), m = s.match(new RegExp(`^(?:async )?function ${name}\\([\\s\\S]*?\\n?\\}$`, 'm')) || s.match(new RegExp(`^const ${name} = .*$`, 'm')); return m && m[0]; };
  const diff = ['BK_STATE', 'gradeBackup', 'readBackup', 'markBackup', 'oldBackup', 'fullTag', 'backupList', 'cleanBackup', 'cleanData', 'dataSum'].filter(k => !body(WF, k) || body(WF, k) !== body(SF, k)); ok('正常版和安全版用的檢查程式一字不差', !diff.length, diff);
  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
