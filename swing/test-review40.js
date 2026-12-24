/*
 * ChatGPT 40 號檔的反例：node swing/test-review40.js
 * 備份救回的最後一步：每一次寫入、刪除的前後都中斷一次，錯配的資料不能放行，正確的要能自己接著做完。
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
  const paste = (x, skip) => { for (const k of Object.keys(x || {})) if (k !== skip) { if (x[k] == null) delete E.kv[k]; else E.kv[k] = JSON.parse(x[k]); } };
  const begin = async (b = bk, skip) => { E = mk(clone(cur), { MAINT: '維護中' }); r = await post({ backup: b, start: true }); paste(r.j.rescue, skip); delete E.env.MAINT; return E; };
  // 排程整個拋錯也算「這一分鐘沒有放行」，跟 Cloudflare 一樣，下一分鐘再跑
  const tick = async (hm, d) => { try { await go(E, at(hm, d), async () => { const L = []; await W.default.scheduled({ scheduledTime: at(hm, d) }, E.env, { waitUntil: p => L.push(p) }); for (const p of L) await p; }); } catch (e) { /* 這一分鐘中斷 */ } };
  // 看修改會不會被收：送完把資料放回去，不影響後面
  const edit = async (hm, d) => { const keep = clone(E.kv); let s; try { s = (await call(E, '/orders', { body: { rows: [] } }, at(hm, d))).status; } catch (e) { s = 'throw'; } E.kv = keep; return s; };
  const swap = () => { E.kv.orders = clone(cur.orders); };
  // 包住假 KV 的每一次寫入、刪除。f(第幾次, 哪個 key, put／delete, 真的去做) 自己決定做不做、拋不拋錯
  const hook = f => { const { put, delete: del } = E.env.KV; let i = 0; E.env.KV.put = (k, v, o) => f(++i, k, 'put', () => put(k, v, o)); E.env.KV.delete = k => f(++i, k, 'delete', () => del(k)); return () => { E.env.KV.put = put; E.env.KV.delete = del; }; };
  const boom = () => { throw new Error('KV PUT failed: 429'); };
  const ACT = /賣 1\/3|賣出「全部」|限價賣出|現在就掛|現在掛|明天要賣|停損成立|前掛零股/;

  await sec('40 號檔的反例', async () => {
    for (const [name, key, before] of [['刪除停用記號之前', 'safeMode', true], ['刪除停用記號之後', 'safeMode', false], ['刪除計畫之前', 'rescue', true], ['刪除計畫之後', 'rescue', false]]) {
      await begin(); let done = false; const off = hook(async (i, k, op, real) => { if (op === 'delete' && k === key && !done) { done = true; if (!before) await real(); swap(); boom(); } return real(); });
      await tick('15:00'); off(); const s = [await edit('15:00')]; for (const m of ['15:01', '15:02']) { await tick(m); s.push(await edit(m)); } ok(`${name}中斷、掛單表換回 96：三次修改都拒絕`, done && s.every(x => x === 423), [s, E.kv.rescueBase, E.kv.safeMode]);
    }
    for (const key of ['safeMode', 'rescueBase', 'rescue']) {
      await begin(); let gone = false; const off = hook(async (i, k, op, real) => { if (gone && op === 'put' && k === key) boom(); const x = await real(); if (op === 'delete' && k === 'safeMode') { gone = true; swap(); } return x; });
      await tick('15:00'); off(); const s = [await edit('15:00')]; for (const m of ['15:01', '15:02']) { await tick(m); s.push(await edit(m)); } ok(`刪掉記號後換回 96、之後 ${key} 一直寫不進去：三次修改都拒絕`, gone && s.every(x => x === 423), [s, E.kv.rescueBase, E.kv.safeMode]);
    }
    await begin(); let mid = null; const off = hook(async (i, k, op, real) => { const x = await real(); if (op === 'delete' && k === 'safeMode' && mid === null) { mid = 0; mid = (await W.default.fetch(new Request('https://w.example/orders', { method: 'POST', headers: { 'X-Key': 'k' }, body: '{"rows":[]}' }), E.env, {})).status; } return x; });
    await tick('15:00'); off(); ok('刪掉記號之後、最後核對之前插入一次修改：拒絕，救回照樣完成', mid === 423 && E.kv.orders.rows.length === 1 && await edit('15:01') === 200, [mid, E.kv.orders]);
  });

  await sec('每一次寫入、刪除都中斷一次', async () => {
    // 先數完整恢復要寫幾次；kv 裡放舊的送出紀錄，清理那幾步才會真的寫
    const extra = () => Object.assign(E.kv, { state: { sym: {}, fired: {}, tr: {} }, swingFired: { x: 1 }, ordersFired: { x: 1 }, radarFired: { x: 1 }, swingPush: { id: PREV, status: 'failed', tries: 1, first: 1, at: 1 } });
    await begin(); extra(); const steps = []; let off = hook((i, k, op, real) => { steps.push(op + ' ' + k); return real(); }); await tick('15:00'); off();
    ok(`正例：一次做完，最後一個動作是把底稿寫成完成（共 ${steps.length} 步）`, steps[steps.length - 1] === 'put rescueBase' && E.kv.rescueBase.state === 'done' && !E.kv.rescue && !E.kv.safeMode && await edit('15:00') === 200, steps);
    const leak = [], stuck = [], acts = [], dup = []; let N = 0;
    for (const wrong of [true, false]) for (const mode of ['沒做就失敗', '做了卻回報失敗', '一直失敗到這一分鐘結束']) for (let at0 = 1; at0 <= steps.length; at0++) {
      const last = at0 === steps.length && mode === '做了卻回報失敗';      // 完成那一筆已經寫進去：核對過才寫的，之後換資料不算錯配
      if (wrong && last) continue;
      N++; await begin(); extra(); E.rows = Q(97, 100, { h: '97' }); let hit = false;
      off = hook(async (i, k, op, real) => { if (mode === '一直失敗到這一分鐘結束' ? i >= at0 : i === at0) { if (mode === '做了卻回報失敗') await real(); if (wrong && !hit) swap(); hit = true; boom(); } return real(); });
      await tick('15:00'); off(); const s = [await edit('15:00')], id = `${mode}／第 ${at0} 步 ${steps[at0 - 1]}`; for (const m of ['15:01', '15:02', '15:03']) { await tick(m); s.push(await edit(m)); }
      // 同一分鐘寫入會自己重試：重試前就換成錯的，後面一樣要擋住
      if (wrong ? !s.every(x => x === 423) : s[3] !== 200) (wrong ? leak : stuck).push([id, s]);
      if (wrong) { const h = E.sent.length; for (const m of ['10:01', '10:02']) await tick(m, NEXT); if (E.sent.slice(h).some(x => ACT.test(x))) acts.push(id); }
      else { for (const m of ['15:07', '15:12']) await tick(m); if (E.sent.filter(x => /已恢復自動提醒/.test(x)).length !== 1 || E.kv.rescue || E.kv.safeMode) dup.push([id, E.sent]); }
    }
    ok(`共 ${N} 種中斷：資料被換掉的，之後三次排程都不放行`, !leak.length, leak); ok('資料被換掉的，隔天盤中沒有任何掛單動作', !acts.length, acts);
    ok('資料正確的，都會自己接著做完，不會永遠鎖住', !stuck.length, stuck); ok('資料正確的，恢復通知只有一則，沒有留下多餘的紀錄', !dup.length, dup);
  });

  await sec('每一次讀取都出錯一次', async () => {
    let N = 0; const leak = [], stuck = [], count = {}; await begin(); { const g = E.env.KV.get; E.env.KV.get = async (k, t) => { count[k] = (count[k] || 0) + 1; return g(k, t); }; await tick('15:00'); E.env.KV.get = g; }
    // 計畫、停用記號被晚一點才看到的機房讀成空值；或任何一個 key 讀取拋錯。同時把掛單表換掉（或不換）
    for (const wrong of [true, false]) for (const [key, max] of Object.entries(count)) for (const mode of ['拋錯', '空值']) for (let i0 = 1; i0 <= max; i0++) {
      if (mode === '空值' && !['rescue', 'safeMode'].includes(key)) continue;
      N++; await begin(); const g = E.env.KV.get; let i = 0; E.env.KV.get = async (k, t) => { if (k === key && ++i === i0) { if (wrong) swap(); if (mode === '拋錯') throw new Error('KV GET failed'); return null; } return g(k, t); };
      await tick('15:00'); E.env.KV.get = g; const s = [await edit('15:00')], end = (E.kv.rescueBase || {}).state === 'done'; for (const m of ['15:01', '15:02']) { await tick(m); s.push(await edit(m)); }
      if (wrong ? !end && s.includes(200) : s[2] !== 200) (wrong ? leak : stuck).push([key, mode, i0, s]); if (wrong && end) leak.push(['核對前換掉卻寫成完成', key, mode, i0]);
    }
    ok(`共 ${N} 種讀取問題：資料被換掉的都不放行`, !leak.length, leak); ok('資料正確的，之後都會恢復', !stuck.length, stuck);
  });

  await sec('底稿 × 計畫 × 停用記號，全部交叉', async () => {
    await begin(); const FULL = Object.fromEntries(['swing', 'orders'].map(k => [k, JSON.stringify(E.kv[k])])); const open = clone(E.kv.rescueBase), plan = clone(E.kv.rescue), mark = clone(E.kv.safeMode); let closing = null; { const off = hook(async (i, k, op, real) => { if (op === 'delete') boom(); return real(); }); await tick('15:00'); off(); closing = clone(E.kv.rescueBase); } await tick('15:01'); const done = clone(E.kv.rescueBase);
    E = mk(clone(cur), { MAINT: '維護中' }); await post({ backup: bk, start: true }); await post({ cancel: true }); const cancelled = clone(E.kv.rescueBase);
    const bases = { 進行中: open, 收尾中: closing, 完成: done, 別次放棄: cancelled, 沒有: undefined, 壞格式: '{壞', 空物件: {}, 改過狀態: { ...open, state: 'done' }, 收尾缺項: { ...closing, p: { ...closing.p, want: {} } } };
    const plans = { 完整: plan, 沒有: undefined, 壞格式: '{壞', 空物件: {}, 缺項: { ...plan, want: {} }, 別次: { ...plan, id: 'other' } };
    const marks = { 同次: mark, 沒有: undefined, 維護: { at: 1, why: 'maint' }, 中斷: { at: 1, why: 'gap' }, 空物件: {}, 壞格式: '{壞', 別次: { at: 1, why: 'rescue', id: 'other' }, 沒編號: { at: 1, why: 'rescue' } };
    const leak = [], stuck = []; let N = 0, none = 0;
    for (const half of ['swing', 'orders', 'both', '']) for (const [a, b0] of Object.entries(bases)) for (const [c, p0] of Object.entries(plans)) for (const [d, m0] of Object.entries(marks)) {
      N++; E = mk(clone(cur));
      E.kv = { ...clone(cur), beat: { at: at('14:59') } }; if (half !== 'both') paste(FULL, half); for (const [k, v] of [['rescueBase', b0], ['rescue', p0], ['safeMode', m0]]) if (v !== undefined) E.kv[k] = clone(v); 
      await tick('15:00'); const s = [await edit('15:00')]; await tick('15:01'); s.push(await edit('15:01'));
      // 三份都沒有「還沒做完」的線索：底稿寫著結束（或沒有）、沒有計畫、記號也不是救回。系統看不出來，列為限制
      const blind = ['完成', '別次放棄', '沒有'].includes(a) && c === '沒有' && !['同次', '別次', '沒編號'].includes(d);
      if (blind) { none++; continue; } if (half && s.includes(200)) leak.push([half, a, c, d, s]); if (!half && ['進行中', '收尾中'].includes(a) && c === '完整' && !['別次', '沒編號'].includes(d) && s[1] !== 200) stuck.push([a, c, d, s]);
    }
    ok(`共 ${N} 種（其中 ${none} 種三份都沒有線索，不列入）：沒貼完的都不放行`, !leak.length, leak.slice(0, 20)); ok('全部貼完、紀錄對得上的都會恢復', !stuck.length, stuck);
  });

  await sec('收尾到一半的畫面', async () => {
    const half = async () => { await begin(); let hit = false; const off = hook(async (i, k, op, real) => { const x = await real(); if (op === 'delete' && k === 'rescue' && !hit) { hit = true; swap(); boom(); } return x; }); await tick('15:00'); off(); E.env.MAINT = '維護中'; };
    await half(); r = await post({ backup: bk }, '15:01'); const x = r.j.rescue; ok('計畫已經收掉、掛單表變了：選原本那一份，只給掛單表要重貼的內容', r.j.fine === false && x && Object.keys(x).join() === 'orders', [x && Object.keys(x), r.j.note]);
    paste(x); r = await post({ backup: bk }, '15:02'); delete E.env.MAINT; await tick('15:03'); ok('貼回去之後說可以恢復，也真的恢復', r.j.fine === true && await edit('15:03') === 200, [r.j, E.kv.rescueBase]);
    await half(); r = await post({ backup: raw, start: true }, '15:01'); ok('這時換另一份檔案：不給開始', !r.j.rescue && r.j.fine === false, r.j);
    await half(); E.kv.swing = clone(cur.swing); r = await post({ cancel: true }, '15:01'); delete E.env.MAINT; await tick('15:02'); ok('這時貼回最原始的內容：可以放棄，也會恢復', r.status === 200 && await edit('15:02') === 200, r.t);
    await half(); r = await post({ cancel: true }, '15:01'); ok('這時沒有貼回原始內容：不能放棄', r.status === 409, r.t);
    await half(); E.kv.rescueBase.p = { ...E.kv.rescueBase.p, want: {} }; paste((await post({ backup: bk }, '15:01')).j.rescue); delete E.env.MAINT; await tick('15:02'); ok('收尾中的底稿被改過：不恢復', await edit('15:02') === 423, E.kv.rescueBase);
  });

  await sec('放棄救回的中斷', async () => {
    const count = async (f, wrong) => { E = mk(clone(cur), { MAINT: '維護中' }); await post({ backup: bk, start: true }); const off = hook(f); try { await post({ cancel: true }); } catch (e) { /* 中斷 */ } off(); if (wrong) E.kv.orders = table([row({ b1: 111 })]); delete E.env.MAINT; };
    const steps = []; await count((i, k, op, real) => { steps.push(op + ' ' + k); return real(); }); await tick('15:00'); ok('正例：正式放棄之後恢復', await edit('15:00') === 200, steps);
    const leak = [], stuck = [];
    for (let i0 = 1; i0 <= steps.length; i0++) for (const after of [false, true]) for (const wrong of [true, false]) {
      await count(async (i, k, op, real) => { if (i >= i0 && (!after || i === i0)) { if (after) await real(); boom(); } return real(); }, wrong); const s = []; for (const m of ['15:00', '15:01']) { await tick(m); s.push(await edit(m)); }
      if (wrong) { if (s.includes(200)) leak.push([i0, after, s]); } else { if (s[1] !== 200) { E.env.MAINT = '維護中'; await post({ cancel: true }, '15:02'); delete E.env.MAINT; await tick('15:03'); s.push(await edit('15:03')); } if (s[s.length - 1] !== 200) stuck.push([i0, after, s]); }
    }
    ok('放棄途中中斷、資料又變了：不放行', !leak.length, leak); ok('放棄途中中斷、資料沒變：再按一次就能完成', !stuck.length, stuck);
    await count((i, k, op, real) => real(), true); await tick('15:00'); ok('已經放棄、還沒恢復之前資料被換掉：不放行', await edit('15:00') === 423, E.kv.safeMode);
  });

  await sec('完成之後，照常使用', async () => {
    await begin(); await tick('15:00'); const a = (await call(E, '/orders', { body: { rows: [{ code: '9001', b1: 50 }] } }, at('15:01'))).status; await tick('15:02'); ok('恢復後改掛單表：收下，而且不會又鎖住', a === 200 && await edit('15:02') === 200 && E.kv.orders.rows[0].b1 === 50, [a, E.kv.safeMode]);
    E.env.MAINT = '維護中'; await tick('15:03'); delete E.env.MAINT; await tick('15:04'); ok('之後另外開一次維護模式：照常恢復', await edit('15:04') === 200, E.kv.safeMode);
    E.env.MAINT = '維護中'; r = await post({ backup: bk, start: true }, '15:05'); paste(r.j.rescue); delete E.env.MAINT; await tick('15:06'); ok('之後再做一次救回：照常完成', !!r.j.rescue && await edit('15:06') === 200, [r.t.slice(0, 300), E.kv.rescueBase]);
    const plan = (await begin(), clone(E.kv.rescue)); await tick('15:00'); E.kv.rescue = plan; ok('完成後又讀到舊計畫：先鎖住', await edit('15:00') === 423, E.kv.rescueBase); await tick('15:01'); ok('核對過資料沒變，下一分鐘清掉並恢復', await edit('15:01') === 200 && !E.kv.rescue, [E.kv.rescue, E.kv.safeMode]);
    E.kv.safeMode = { at: 1, why: 'rescue', id: E.kv.rescueBase.id }; swap(); await tick('15:02'); ok('底稿寫完成、同一次的記號還在、資料卻不對：不放行', await edit('15:02') === 423, E.kv.safeMode);
  });

  console.log(`${n} 項，${bad ? bad + ' 項不符' : '全部通過'}`);
  process.exit(bad ? 1 : 0);
})();
