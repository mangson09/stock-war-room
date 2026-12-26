/*
 * ChatGPT 42 號檔之後的縮小版：node swing/test-review42.js
 * 這一版拿掉「用備份寫回資料」，只留備份、下載和比對差異。這裡確認三件事：
 *   一、任何寫回的要求都進不來，比對完全不寫資料
 *   二、KV 裡萬一有舊的救回紀錄，一直鎖著等人工處理，不會自己放行
 *   三、一般的維護模式、第一次安裝、中斷，不管在哪一步斷掉，都會自己恢復
 * 全部用假資料、假時間，不連網路。WORKER_FILE=舊版路徑 可以拿舊版來對照。
 */
'use strict';
const T = require('./fake.js'), { D, PREV, NEXT, at, mk, go, P, Q } = T;
(async () => {
  const W = await T.load([]), call = T.caller(W), clone = x => JSON.parse(JSON.stringify(x));
  let n = 0, bad = 0, E, r;
  const ok = (name, c, x) => { n++; if (!c) bad++; console.log(c ? '✓' : '✗', name, c && !process.env.SHOW ? '' : '\n   ' + JSON.stringify(x === undefined ? null : x).slice(0, 1500)); };
  const sec = async (t, f) => { console.log('── ' + t); try { await f(); } catch (e) { ok('這一節中斷：' + e.message, false, String(e.stack).split('\n')[1]); } };
  const row = o => ({ code: '9999', name: '測試', b1: null, b2: null, keep: null, stop: null, stopBy: '1h', ...o }), table = R => ({ date: D, set: `${D}T00:55:00.000Z`, rows: R });
  const scan = { v: 1, date: PREV, made: `${PREV}T06:50:00.000Z`, cands: [], nearMiss: [], hold: [], universe: {}, market: { close: 30000, upper: 31000, lower: 29000, trend: 1 }, positions: [] };
  const cur = { swing: { scan, positions: [P({ shares: 500 })], closed: [], rev: 'r2' }, orders: table([row({ b1: 96 })]) };
  const bk = (await call(mk({ swing: { ...cur.swing, positions: [P()] }, orders: table([row({ b1: 94, stop: 90 })]) }), '/backup/export')).j, raw = { positions: [P()], closed: [], rev: 'x' };
  const post = (body, hm = '14:50') => call(E, '/backup/restore', { body }, at(hm));
  // 排程整個拋錯也算「這一分鐘沒有放行」，跟 Cloudflare 一樣，下一分鐘再跑
  const tick = async (hm, d) => { try { await go(E, at(hm, d), async () => { const L = []; await W.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }); } catch (e) { /* 這一分鐘中斷 */ } };
  // 看修改會不會被收：送完把資料放回去，不影響後面
  const edit = async (hm, d) => { const keep = clone(E.kv); let s; try { s = (await call(E, '/orders', { body: { rows: [], base: ((E.kv.orders || {}).set) || '' } }, at(hm, d))).status; } catch (e) { s = 'throw'; } E.kv = keep; return s; };
  const three = async (hms = ['15:00', '15:01', '15:02'], d) => { const s = []; for (const m of hms) { await tick(m, d); s.push(await edit(m, d)); } return s; };
  // 包住假 KV 的寫入、刪除。f(第幾次, 哪個 key, put／delete, 真的去做) 自己決定做不做、拋不拋錯
  const hook = f => { const { put, delete: del } = E.env.KV; let i = 0; E.env.KV.put = (k, v, o) => f(++i, k, 'put', () => put(k, v, o)); E.env.KV.delete = k => f(++i, k, 'delete', () => del(k)); return () => { E.env.KV.put = put; E.env.KV.delete = del; }; };
  const reads = f => { const g = E.env.KV.get, c = {}; E.env.KV.get = async (k, t) => { c[k] = (c[k] || 0) + 1; const x = await f(k, c[k]); return x === undefined ? g(k, t) : x; }; return () => { E.env.KV.get = g; return c; }; };
  const boom = () => { throw new Error('KV failed: 429'); };
  const ACT = /賣 1\/3|賣出「全部」|限價賣出|現在就掛|現在掛|明天要賣|停損成立|前掛零股/, back = () => E.sent.filter(x => /已恢復自動提醒/.test(x)).length;

  await sec('一、寫回的要求全部拒絕，資料一個字都不動', async () => {
    const asks = { 直接覆寫: { backup: bk, confirm: true }, 開始救回: { backup: bk, start: true }, 放棄救回: { cancel: true }, 開始救回加放棄: { backup: bk, start: true, cancel: true }, 用文字要求: { backup: bk, start: 'yes' }, 舊格式開始救回: { backup: raw, start: true }, 空的: null };
    for (const maint of [false, true]) {
      const wrong = []; for (const [name, body] of Object.entries(asks)) {
        E = mk({ ...clone(cur), beat: { at: at('14:49') } }, maint ? { MAINT: '維護中' } : {}); const was = JSON.stringify(E.kv); let w = 0; const off = hook((i, k, op, real) => { w++; return real(); });
        r = body ? await post(body) : await go(E, at('14:50'), async () => { const x = await W.default.fetch(new Request('https://w.example/backup/restore', { method: 'POST', headers: { 'X-Key': 'k' }, body: 'null' }), E.env, {}); return { status: x.status, t: await x.text() }; }); off();
        if (r.status !== 409 || w || JSON.stringify(E.kv) !== was || /"rescue"|"swing":"/.test(r.t)) wrong.push([name, r.status, w, r.t.slice(0, 200)]);
      }
      ok(`${maint ? '維護模式中' : '平常'}：${Object.keys(asks).length} 種寫回要求都拒絕，沒有任何寫入，也不給要貼的內容`, !wrong.length, wrong);
    }
    E = mk(clone(cur), { MAINT: '維護中' }); const L = []; for (const p of ['recover', 'start', 'cancel', 'confirm', 'apply']) L.push((await call(E, '/backup/' + p, { body: { backup: bk, confirm: true, start: true } })).status); ok('其他猜得到的網址：都沒有這個功能', L.every(x => x === 404), L);
    E = mk(clone(cur)); r = await call(E, '/backup/restore', { body: { backup: bk }, headers: { 'X-Key': 'no' } }); ok('比對差異也要密碼', r.status === 401, r.t);
  });

  await sec('一、比對差異：看得到差別，不管讀取順不順都不寫資料', async () => {
    E = mk(clone(cur)); await edit('14:49'); r = await post({ backup: bk }); ok('正例：列出每一項差別', r.status === 200 && r.j.readOnly && !r.j.same && /500/.test(r.t) && /777/.test(r.t) && /96/.test(r.t) && /94/.test(r.t), r.t);
    ok('回覆裡沒有要貼的內容、沒有「可以恢復」', !['rescue', 'fine', 'canStart', 'started', 'guard'].some(k => k in r.j), Object.keys(r.j));
    let N = 0; const wrong = [];
    for (const maint of [false, true]) for (const left of [false, true]) for (const mode of ['正常', '讀空', '拋錯']) for (const key of ['swing', 'orders', 'safeMode', 'rescue', 'rescueBase']) for (const b of [bk, raw]) {
      N++; E = mk({ ...clone(cur), beat: { at: at('14:49') }, ...(left ? { rescueBase: { state: 'closing' }, rescue: {} } : {}) }, maint ? { MAINT: '維護中' } : {}); const was = JSON.stringify(E.kv); let w = 0; const off = hook((i, k, op, real) => { w++; return real(); });
      const o2 = reads(k => { if (k === key && mode === '讀空') return null; if (k === key && mode === '拋錯') boom(); }); try { r = await post({ backup: b }); } catch (e) { r = { t: 'throw' }; } o2(); off();
      if (w || JSON.stringify(E.kv) !== was || r.t === 'throw' || (mode !== '正常' && r.j.same)) wrong.push([maint, left, mode, key, w, r.t.slice(0, 200)]);
    }
    ok(`共 ${N} 種（維護模式、舊紀錄、讀空、拋錯）：都沒有寫入，讀不到也不會說一致`, !wrong.length, wrong);
    for (const o of [{}, { MAINT: '維護中' }]) { E = mk(clone(cur), o); r = await call(E, '/backup/export'); ok(`${o.MAINT ? '維護模式中' : '平常'}可以下載備份，內容跟現在一樣`, r.status === 200 && r.j.data.positions[0].shares === 500 && r.j.data.orders.rows[0].b1 === 96, r.t); }
  });

  await sec('二、萬一有舊的救回紀錄：一直鎖著等人工', async () => {
    const bases = { 沒有: undefined, 進行中: { state: 'open' }, 收尾中: { state: 'closing' }, 完成: { state: 'done' }, 放棄: { state: 'cancelled' }, 壞掉: '{壞', 空物件: {} }, plans = { 沒有: undefined, 完整: { v: 2, id: 'x' }, 壞掉: '{壞', 空物件: {} };
    const marks = { 沒有: undefined, 維護: { at: 1, why: 'maint' }, 中斷: { at: 1, why: 'gap' }, 第一次: { at: 1, why: 'init' }, 空物件: {}, 壞掉: '{壞', 救回: { at: 1, why: 'rescue' }, 已放棄: { at: 1, why: 'cancelled' } };
    const leak = [], stuck = [], acts = [], lost = []; let N = 0, free = 0;
    for (const viaMaint of [false, true]) for (const [a, b0] of Object.entries(bases)) for (const [c, p0] of Object.entries(plans)) for (const [d, m0] of Object.entries(marks)) {
      N++; E = mk({ ...clone(cur), beat: { at: at('14:58') } }); for (const [k, v] of [['rescueBase', b0], ['rescue', p0], ['safeMode', m0]]) if (v !== undefined) E.kv[k] = clone(v);
      if (viaMaint) { E.env.MAINT = '維護中'; await tick('14:59'); delete E.env.MAINT; }
      const keep = JSON.stringify([E.kv.rescueBase, E.kv.rescue]), id = [viaMaint, a, c, d], first = await edit('14:59'), s = await three();
      if (a === '沒有' && c === '沒有' && d !== '救回') { free++; if (s[1] !== 200) stuck.push([...id, s]); continue; }
      if (first === 200 || s.includes(200)) leak.push([...id, first, s]); if (JSON.stringify([E.kv.rescueBase, E.kv.rescue]) !== keep || E.kv.resume) lost.push(id);
      E.rows = Q(97, 100, { h: '97' }); const h = E.sent.length; for (const m of ['10:01', '10:02']) await tick(m, NEXT); if (E.sent.slice(h).some(x => ACT.test(x))) acts.push(id);
    }
    ok(`共 ${N} 種組合，其中 ${N - free} 種有舊紀錄：修改全部拒絕，刪掉維護模式也一樣`, !leak.length, leak.slice(0, 10)); ok('舊紀錄原封不動，不會自己清掉或判定完成', !lost.length, lost.slice(0, 10));
    ok('隔天盤中沒有任何叫你買賣的提醒', !acts.length, acts); ok(`正例：沒有舊紀錄的 ${free} 種都會自己恢復`, !stuck.length, stuck);
    // 排程跑過一次之後，停用記號和舊紀錄都在：任何一份讀空、讀錯，都不放行
    const w2 = []; for (const left of [{ rescueBase: { state: 'closing' } }, { rescue: { v: 2 } }, { rescueBase: { state: 'done' }, rescue: { v: 2 } }]) for (const key of ['safeMode', 'rescueBase', 'rescue']) for (const mode of ['只有第一次讀空', '一直讀空', '一直拋錯']) {
      E = mk({ ...clone(cur), beat: { at: at('09:58') }, ...clone(left) }); await tick('09:59'); E.rows = Q(97, 100, { h: '97' }); const s = []; for (const m of ['10:00', '10:01', '10:02']) for (const f of [() => tick(m), async () => s.push(await edit(m))]) { const off = reads((k, i) => { if (k !== key) return; if (mode === '一直拋錯') boom(); if (mode === '一直讀空' || i === 1) return null; }); await f(); off(); }
      if (s.includes(200) || E.sent.some(x => ACT.test(x)) || E.kv.resume) w2.push([Object.keys(left), key, mode, s]);
    }
    ok('排程跑過之後，任何一份紀錄讀空或讀錯：不收修改、不叫賣、不恢復', !w2.length, w2);
    E = mk({ ...clone(cur), beat: { at: at('14:58') }, rescueBase: { state: 'closing' } }); await three(['14:59', '15:00']); r = await call(E, '/orders', { body: { rows: [] } }, at('15:01')); ok('畫面說明卡在哪裡、看哪一段說明', r.status === 423 && /SETUP\.md/.test(r.t) && /救回紀錄/.test(r.t), r.t);
    E.env.MAINT = '維護中'; await tick('15:03'); for (const k of ['rescue', 'rescueBase', 'safeMode']) delete E.kv[k]; await tick('15:04'); const mark = clone(E.kv.safeMode || null), still = await edit('15:04'); delete E.env.MAINT; const s = await three(['15:06', '15:07', '15:12']);
    ok('照 SETUP.md 人工核對、刪掉三份紀錄、等停用記號重新出現再關維護模式：先清理再恢復，只通知一次，資料沒變', mark && mark.why === 'maint' && still === 423 && s[2] === 200 && back() === 1 && E.kv.orders.rows[0].b1 === 96, [mark, still, s, E.sent]);
    // 清理到一半才冒出舊紀錄
    E = mk({ ...clone(cur), state: {}, safeMode: { at: 1, why: 'maint' } }); let done = false; const off = hook(async (i, k, op, real) => { const x = await real(); if (k === 'state' && !done) { done = true; E.kv.rescue = {}; } return x; }); await tick('15:00'); off(); ok('清理到一半才看到舊紀錄：不放行', done && await edit('15:00') === 423 && (await three(['15:01', '15:02'])).every(x => x === 423), E.kv.safeMode);
  });

  await sec('三、一般的停用和恢復：每一步都中斷一次，都會自己接著做完', async () => {
    const start = why => { E = mk({ ...clone(cur), safeMode: { at: 1, why }, state: { sym: {}, fired: {}, tr: {} }, swingFired: { x: 1 }, ordersFired: { x: 1 }, radarFired: { x: 1 }, swingPush: { id: PREV, status: 'failed', tries: 1, first: 1, at: 1 } }); };
    start('maint'); const steps = []; let off = hook((i, k, op, real) => { steps.push(op + ' ' + k); return real(); }); await tick('15:00'); off();
    ok(`正例：一次做完，最後一個動作是刪掉停用記號（共 ${steps.length} 步）`, steps[steps.length - 1] === 'delete safeMode' && await edit('15:00') === 200, steps);
    const early = [], stuck = [], dup = []; let N = 0;
    for (const why of ['maint', 'gap', 'init', 'safe']) for (const mode of ['沒做就失敗', '做了卻回報失敗', '一直失敗到這一分鐘結束']) for (let i0 = 1; i0 <= steps.length; i0++) {
      N++; start(why); off = hook(async (i, k, op, real) => { if (mode === '一直失敗到這一分鐘結束' ? i >= i0 : i === i0) { if (mode === '做了卻回報失敗') await real(); boom(); } return real(); });
      await tick('15:00'); off(); const held = !!E.kv.safeMode, s = [await edit('15:00'), ...await three(['15:01', '15:02'])], id = [why, mode, steps[i0 - 1], s]; if (held && s[0] === 200) early.push(id); if (s[2] !== 200) stuck.push(id); for (const m of ['15:07', '15:12']) await tick(m); if (back() !== 1) dup.push([...id, back()]);
    }
    ok(`共 ${N} 種寫入中斷：停用記號還在時都不收修改`, !early.length, early); ok('都會自己接著做完，不會永遠鎖住', !stuck.length, stuck); ok('恢復通知都只有一則', !dup.length, dup);
    start('maint'); off = reads(() => undefined); await tick('15:00'); const count = off(), w = []; N = 0;
    for (const [key, max] of Object.entries(count)) for (let i0 = 1; i0 <= max; i0++) { N++; start('maint'); off = reads((k, i) => { if (k === key && i === i0) boom(); }); await tick('15:00'); off(); const s = [await edit('15:00'), ...await three(['15:01', '15:02'])]; if (s[2] !== 200) w.push([key, i0, s]); }
    ok(`共 ${N} 種讀取出錯：之後都會恢復`, !w.length, w);
    E = mk({ ...clone(cur), beat: null }); const a = await edit('15:00'); await tick('15:01'); ok('第一次安裝：排程跑過才收修改', a === 423 && await edit('15:01') === 200, a);
  });

  await sec('資料壞掉時：照 SETUP.md 重新輸入走得完', async () => {
    E = mk({ ...clone(cur), swing: '{壞掉', orders: '{壞掉', beat: { at: at('14:58') } }); r = await call(E, '/swing/state', {}, at('14:58')); ok('壞掉時：網頁讀不到，不會當成沒有持倉', r.status === 500, r.t);
    r = await call(E, '/swing/buy', { body: { code: '9999', name: '測試', mkt: 'tse', date: '2026-10-01', price: '100', shares: '777' } }, at('14:58')); ok('壞掉時直接補登：拒絕，不會蓋掉原本的內容', r.status === 500 && E.kv.swing === '{壞掉', r.t);
    E.env.MAINT = '維護中'; await tick('14:59'); E.kv.swing = { positions: [], closed: [] }; E.kv.orders = { date: D, rows: [] }; delete E.env.MAINT; await tick('15:00'); await tick('15:01');
    r = await call(E, '/swing/buy', { body: { code: '9999', name: '測試', mkt: 'tse', date: '2026-10-01', price: '100', shares: '777' } }, at('15:02')); const o = await call(E, '/orders', { body: { date: D, rows: [row({ b1: 94, stop: 90 })] } }, at('15:02')), p = ((E.kv.swing || {}).positions || [])[0] || {};
    ok('壞的內容換成明確的 0 筆（SETUP.md）、恢復後：持倉補登和掛單表都收下（限制開新倉也不擋補登）', r.status === 200 && o.status === 200 && p.shares === 777 && p.price === 100 && E.kv.orders.rows[0].b1 === 94, [r.t, o.t, E.kv.swing]);
    ok('補登的持倉還沒有停損線，要等下一次收盤掃描', p.stop === null, p); E.rows = Q(80, 100, { h: '99', l: '79' }); const h = E.sent.length; for (const m of ['13:19', '13:20', '13:21']) await tick(m, NEXT); ok('停損線還沒算出來之前：不會亂叫賣這檔波段持倉', !E.sent.slice(h).some(x => /【波段/.test(x) && ACT.test(x)), E.sent.slice(h));
    r = await post({ backup: bk }, '15:03'); ok('補登完再比對：股數、買進價一樣，只剩停損線等掃描才有的欄位', r.j.after.positions === 1 && r.j.now.positions === 1, r.t.slice(0, 900));
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
